import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { AppContext } from './appContext'
import type { AppApi } from './appContext'
import { clearStoredAccount, readStoredAccount, storeAccount } from './auth'
import type { Account, Device, DeviceInput, Pet, PlanetRoute, View } from './nav'
import { buildDevice, mergeDevice } from './provisioning'
import { migrateLegacyWorkspace, readStoredDevices, readStoredPets, removeLegacyPetMedia, storeDevices, storePets } from './storage'
import { AvatarPickerView } from './views/AvatarPicker'
import { DeviceView } from './views/Device'
import { HotspotBindView } from './views/HotspotBind'
import { Mall } from './views/Mall'
import { PetProfileView } from './views/PetProfile'
import { PurchaseView } from './views/Purchase'
import { ScanView } from './views/Scan'
import { SettingsView } from './views/Settings'
import { Splash } from './views/Splash'

const PlanetPreview = lazy(() => import('./views/PlanetPreview'))
const CatStudio = lazy(() => import('./views/CatStudio'))
const previewEnabled = import.meta.env.DEV || import.meta.env.VITE_PLANET_PREVIEW === '1'
const catStudioEnabled = import.meta.env.DEV || import.meta.env.VITE_CAT_STUDIO_PREVIEW === '1'

// 初始状态：星球上预置一台未绑定饮水舱（与一只待录入的猫），
// 首次扫描饮水机二维码即默认绑定这台设备，数据在绑定后按已录入宠物生成
const initialDevices: Device[] = [
  buildDevice({
    productId: 'smart-water',
    sn: 'PF24050007',
    mac: 'A4:C1:38:2B:71:0C',
    wifiSsid: null,
    status: 'unbound',
    source: 'scan',
  }),
]

function renderView(view: View): ReactNode {
  switch (view.name) {
    case 'splash':
      return <Splash />
    case 'mall':
      return <Mall />
    case 'purchase':
      return <PurchaseView productId={view.productId} />
    case 'scan':
      return <ScanView expectProductId={view.expectProductId} returnTo={view.returnTo} />
    case 'hotspot':
      return <HotspotBindView returnTo={view.returnTo} />
    case 'provision':
      return <ScanView initialPayload={view.payload} source={view.source} returnTo={view.returnTo} />
    case 'settings':
      return <SettingsView />
    case 'catStudio':
      return <Suspense fallback={<div className="grid flex-1 place-items-center bg-[#f8f2e7] text-sm">正在打开毛色工坊</div>}><CatStudio /></Suspense>
    case 'home':
      return null
    case 'planetPreview':
      return <Suspense fallback={<div className="grid flex-1 place-items-center text-sm text-[#8b8068]">正在打开星球…</div>}><PlanetPreview route={view} /></Suspense>
    case 'avatarPicker':
      return <AvatarPickerView />
    case 'device':
      return <DeviceView deviceId={view.deviceId} returnTo={view.returnTo} />
    case 'petCapture':
      return <Suspense fallback={null}><CatStudio key={view.petId ?? 'create'} entry={view} /></Suspense>
    case 'petProfile':
      return <PetProfileView petId={view.petId} returnTo={view.returnTo} />
  }
}

function App() {
  const [account, setAccount] = useState<Account | null>(() => readStoredAccount())
  const [view, setView] = useState<View>(() => {
    const preview = new URLSearchParams(location.search).get('preview')
    if (catStudioEnabled && preview === 'cat-studio') return { name: 'catStudio' }
    if (!account) return { name: 'splash' }
    return previewEnabled && preview === 'planet'
      ? { name: 'planetPreview' }
      : { name: 'home' }
  })
  const [homeRoute, setHomeRoute] = useState<PlanetRoute | null>(() => view.name === 'home' ? view : null)
  const [devices, setDevices] = useState<Device[]>(() => {
    const id = readStoredAccount()?.id
    if (id) migrateLegacyWorkspace(id)
    return id ? readStoredDevices(initialDevices, id) : []
  })
  const [pets, setPets] = useState<Pet[]>(() => { const id = readStoredAccount()?.id; return id ? readStoredPets(id) : [] })

  const [storageError, setStorageError] = useState<string | null>(null)
  const navigate = useCallback((next: View) => {
    if (next.name === 'home') setHomeRoute(next)
    // The developer preview has its own world and WebGL context.
    if (next.name === 'planetPreview') setHomeRoute(null)
    setView(next)
  }, [])

  const addDevice = useCallback((input: DeviceInput) => {
    setDevices(previous => mergeDevice(previous, input))
  }, [])

  const removeDevice = useCallback((deviceId: string) => {
    setDevices((prev) => prev.filter((device) => device.id !== deviceId))
  }, [])

  const addPet = useCallback(async (next: Pet) => {
    if (!account) throw new Error('请先登录')
    await storePets([...pets, next], account.id)
    setPets((prev) => [...prev, next])
  }, [account, pets])

  const updatePet = useCallback(async (next: Pet) => {
    if (!account) throw new Error('请先登录')
    const updated = pets.map((pet) => pet.id === next.id ? next : pet)
    await storePets(updated, account.id)
    setPets(updated)
  }, [account, pets])

  const removePet = useCallback(async (petId: string) => {
    if (!account) throw new Error('请先登录')
    const updated = pets.filter((pet) => pet.id !== petId)
    await storePets(updated, account.id)
    setPets(updated)
  }, [account, pets])

  const updateDevice = useCallback((deviceId: string, patch: Pick<Device, 'flowEnabled' | 'lightEnabled'>) => {
    setDevices((prev) => prev.map((device) => device.id === deviceId ? { ...device, ...patch } : device))
  }, [])

  const signIn = useCallback((next: Account) => {
    try {
      migrateLegacyWorkspace(next.id)
      const profile = localStorage.getItem(`silifield:profile:${next.id}`)
      const saved = profile ? JSON.parse(profile) as Account : next
      const restored = { ...next, avatarId: saved.avatarId, avatarImage: saved.avatarImage, notifications: saved.notifications }
      storeAccount(restored)
      setDevices(readStoredDevices(initialDevices, next.id))
      setPets(readStoredPets(next.id))
      setAccount(restored)
      navigate({ name: 'home' })
    } catch {
      setStorageError('本地资料读取失败，请释放存储空间后重试。')
    }
  }, [navigate])

  const updateAccount = useCallback((patch: Partial<Account>) => {
    if (!account) return
    const next = { ...account, ...patch }
    try {
      localStorage.setItem(`silifield:profile:${next.id}`, JSON.stringify(next))
      storeAccount(next)
      setAccount(next)
    } catch { setStorageError('账号偏好保存失败，请释放存储空间后重试。') }
  }, [account])

  const signOut = useCallback(() => {
    clearStoredAccount()
    setAccount(null)
    setPets([])
    setDevices([])
    setHomeRoute(null)
    setView({ name: 'splash' })
  }, [])

  // 配网结果持久化，刷新后绑定关系不丢失
  useEffect(() => {
    if (!account) return
    let active = true
    void Promise.resolve().then(() => storeDevices(devices, account.id)).catch(() => {
      if (active) setStorageError('设备设置未能保存，请释放存储空间后重试。')
    })
    return () => { active = false }
  }, [devices, account])

  const activeAccountId = account?.id
  useEffect(() => {
    if (!activeAccountId) return
    let active = true
    void removeLegacyPetMedia(activeAccountId).catch(() => {
      if (active) setStorageError('旧录入照片和视频未能清理，下次登录时会重试。')
    })
    return () => { active = false }
  }, [activeAccountId])

  const api = useMemo<AppApi>(
    () => ({
      view,
      navigate,
      devices,
      addDevice,
      removeDevice,
      pets,
      addPet,
      updatePet,
      removePet,
      updateDevice,
      account,
      signIn,
      updateAccount,
      signOut,
    }),
    [view, navigate, devices, addDevice, removeDevice, pets, addPet, updatePet, removePet, updateDevice, account, signIn, updateAccount, signOut],
  )

  return (
    <AppContext.Provider value={api}>
      <div className="app-shell relative flex flex-col bg-[#f7f7f8] text-[#171717]">
        {storageError && <div role="alert" className="shrink-0 bg-amber-100 p-3 text-sm text-amber-950">{storageError}<button className="ml-3 underline" onClick={() => setStorageError(null)}>知道了</button></div>}
        {account || (catStudioEnabled && view.name === 'catStudio') ? (
          <div className="relative flex min-h-0 flex-1 flex-col">
            {homeRoute && (
              <div
                className={`absolute inset-0 flex flex-col bg-[#ece6d9]${view.name === 'home' ? '' : ' invisible pointer-events-none'}`}
                inert={view.name !== 'home'}
              >
                <Suspense fallback={null}>
                  <PlanetPreview route={homeRoute} visible={view.name === 'home'} />
                </Suspense>
              </div>
            )}
            {renderView(view)}
          </div>
        ) : <Splash />}
      </div>
    </AppContext.Provider>
  )
}

export default App
