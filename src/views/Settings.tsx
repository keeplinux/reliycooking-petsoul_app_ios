import { forgetWater, supportsLan } from '../platform/waterLan'
import { useState } from 'react'
import { Bell, Brush, Cat, MapPin, Plus, ChevronRight, Globe, Info, LogOut, QrCode, Radar, Trash2, TriangleAlert, Wifi } from 'lucide-react'
import { useApp } from '../appContext'
import { TopBar } from '../components/TopBar'
import { AvatarBadge } from '../components/AvatarBadge'
import { payloadFromDevice, statusLabel } from '../provisioning'
import type { Device, Pet } from '../nav'
import { readPartnerBindings, savePartnerBindings } from '../planet-preview/partners'

export function SettingsView() {
  const { navigate, devices, removeDevice, pets, removePet, account, updateAccount, signOut } = useApp()
  const notifications = account?.notifications ?? true
  const [deviceToRemove, setDeviceToRemove] = useState<Device | null>(null)

  const [deleting, setDeleting] = useState<Pet>()
  const [error, setError] = useState('')
  const linked = account && readPartnerBindings(account.id).petId
  const primary = pets.find(p => p.id === linked) ?? pets[0]
  async function deleteCat(pet: Pet) {
    try {
      await removePet(pet.id)
      if (account && linked === pet.id) {
        const others = pets.filter(p => p.id !== pet.id)
        savePartnerBindings(account.id, { ...readPartnerBindings(account.id), petId: others[0]?.id })
      }
      setDeleting(undefined)
    } catch {
      setError('未能更新档案，请检查本机存储。')
    }
  }
  const version = __APP_VERSION__
  const openCoatWorkshop = () => navigate({ name: 'petCapture', petId: primary?.id, bindToPlanet: !primary })

  return (
    <>
      <TopBar title="设置" onBack={() => navigate({ name: 'home' })} />
      <main className="flex flex-1 flex-col gap-3 overflow-y-auto p-4 safe-bottom">
        <button type="button" onClick={openCoatWorkshop} className="flex w-full items-center gap-3 rounded-lg bg-[#f0e7d7] px-4 py-3 text-left text-sm">
            <Brush size={19} className="text-[#75513b]" /><span className="flex-1">毛色工坊</span><ChevronRight size={17} />
        </button>
        <section aria-label="猫咪管理" className="rounded-2xl bg-[#f7f2e9] p-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="m-0 flex items-center gap-2 text-sm font-semibold"><Cat size={18} /> 猫咪管理 <span className="text-xs text-[#8c755e]">{pets.length}</span></h2>
            <button type="button" className="flex min-h-10 items-center gap-1 text-xs font-semibold text-[#744b2b]"
              onClick={() => navigate({ name: 'petCapture', bindToPlanet: !pets.length, returnTo: { name: 'home' } })}><Plus size={15} /> 添加猫咪</button>
          </div>
          {!pets.length && <p className="mb-1 text-xs text-[#867059]">捏一只猫咪，让它住进星球。</p>}
          {pets.map(pet => <div key={pet.id} className="flex items-center gap-1 border-t border-[#75513b]/10 py-1">
            <button type="button" aria-label={'在星球找到' + pet.name} className="flex min-h-14 min-w-0 flex-1 items-center gap-2 text-left"
              onClick={() => navigate({ name: 'home', locate: { kind: 'pet', id: pet.id } })}>
              <MapPin size={17} className="shrink-0 text-[#956135]" />
              <span className="min-w-0"><strong className="block truncate text-sm">{pet.name}</strong>
                <span className="block truncate text-xs text-[#806c57]">{pet.breed}{primary?.id === pet.id && ' · 行程猫'} · 星球定位</span>
              </span>
            </button>
            <button type="button" aria-label={'查看档案 ' + pet.name} className="min-h-11 px-2 text-xs font-semibold text-[#744b2b]"
              onClick={() => navigate({ name: 'petProfile', petId: pet.id })}>档案</button>
            <button type="button" onClick={() => { setDeleting(pet); setError('') }} aria-label={'删除猫咪 ' + pet.name}
              className="grid size-10 place-items-center text-[#8a7663]"><Trash2 size={16} /></button>
          </div>)}
        </section>
        <section aria-label="设备管理" className="rounded-2xl bg-[#f3f4ee] p-3">
          <div className="flex items-center justify-between">
            <h2 className="m-0 flex items-center gap-2 text-sm font-semibold"><Radar size={18} /> 设备管理 <span className="text-xs text-[#69785d]">{devices.length}</span></h2>
            <button type="button" onClick={() => navigate({ name: 'scan' })} className="flex min-h-10 items-center gap-1 text-xs font-semibold text-[#536545]"><Plus size={15} /> 添加设备</button>
          </div>
          {devices.length === 0 ? (
            <p className="px-3 pb-3 text-sm text-[#171717]/45">暂无设备</p>
          ) : (
            devices.map((device) => (
              <div key={device.id} className="rounded-lg px-3 py-3">
                <div className="flex items-center justify-between gap-2">
                  <button type="button" className="min-w-0 text-left" aria-label={'在星球找到' + device.name + ' ' + device.sn}
                    onClick={() => navigate({ name: 'home', locate: { kind: 'device', id: device.id } })}>
                    <span className="flex items-center gap-1 text-sm font-medium"><MapPin size={16} className="shrink-0 text-[#536545]" />{device.name}</span>
                    <p className="m-0 mt-0.5 text-[11px] text-[#171717]/45">
                      {device.sn}
                      {device.wifiSsid ? ` · ${device.wifiSsid}` : ''}
                    </p>
                    <span className="text-xs text-[#536545]">星球定位</span>
                  </button>
                  <div className="flex shrink-0 items-center gap-1">
                    <button type="button" className="min-h-11 px-1 text-xs font-medium text-[#536545]" aria-label={'设备详情 ' + device.name} onClick={() => navigate({ name: 'device', deviceId: device.id })}>{device.status === 'bound' && device.kind === 'water' && supportsLan() ? 'Wi-Fi 控制' : '详情'}</button>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        device.status === 'bound'
                          ? 'bg-[#171717]/5 text-[#171717]/55'
                          : 'bg-amber-100 text-amber-700'
                      }`}
                    >
                      {statusLabel[device.status]}
                    </span>
                    <button
                      type="button"
                      onClick={() => setDeviceToRemove(device)}
                      aria-label={`解绑 ${device.name}`}
                      className="grid h-8 w-8 place-items-center rounded-full text-[#171717]/50 hover:bg-[#171717]/8 hover:text-[#171717]"
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                </div>
                {device.status === 'unbound' && (
                  <button
                    type="button"
                    onClick={() => navigate({ name: 'scan', expectProductId: device.productId })}
                    className="mt-2 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[#171717]/5 text-xs font-medium hover:bg-[#171717]/10"
                  >
                    <QrCode size={14} /> 扫码绑定
                  </button>
                )}
                {device.status === 'pending' && (
                  <button
                    type="button"
                    onClick={() =>
                      navigate({
                        name: 'provision',
                        payload: payloadFromDevice(device),
                        source: 'hotspot',
                      })
                    }
                    className="mt-2 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[#171717]/5 text-xs font-medium hover:bg-[#171717]/10"
                  >
                    <Wifi size={14} /> 手动配网
                  </button>
                )}
              </div>
            ))
          )}
        </section>

        {(import.meta.env.DEV || import.meta.env.VITE_PLANET_PREVIEW === '1') && <section className="rounded-lg bg-[#eef1e6] p-2"><button type="button" onClick={() => navigate({ name: 'planetPreview', layout: 'world' })} className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left"><Globe size={19} className="text-[#73825d]" /><span className="flex-1"><span className="block text-sm font-medium">星球预览</span><span className="text-xs text-[#96917e]">看看草原、树林与流动的溪水</span></span><ChevronRight size={17} /></button></section>}
        <section className="rounded-lg p-0">
          <button
            type="button"
            onClick={() => navigate({ name: 'avatarPicker' })}
            className="flex w-full items-center gap-3 rounded-lg p-4 text-left hover:bg-[#171717]/3"
          >
            <AvatarBadge account={account} size={44} />
            <div className="min-w-0 flex-1">
              <p className="m-0 text-sm font-medium">用户账号</p>
              {account ? (
                <p className="m-0 text-xs text-[#171717]/45">
                  {account.method === 'phone' ? '本机手机号' : '微信账户'}：{account.identifier}
                </p>
              ) : (
                <p className="m-0 text-xs text-[#171717]/45">未登录</p>
              )}
              <p className="m-0 text-xs text-[#171717]/45">
                {pets.length > 0 ? `已录入宠物：${pets.length} 只` : '未录入宠物数字形象'}
              </p>
            </div>
            <ChevronRight size={18} className="shrink-0 text-[#171717]/35" />
          </button>
        </section>

        <section className="rounded-lg p-2">
          <button
            type="button"
            role="switch"
            aria-checked={notifications}
            onClick={() => updateAccount({ notifications: !notifications })}
            className="flex w-full items-center justify-between rounded-lg px-3 py-3 text-left hover:bg-[#171717]/3"
          >
            <span className="flex items-center gap-3">
              <Bell size={18} />
              <span className="text-sm font-medium">消息通知</span>
            </span>
            <span
              className={`relative h-6 w-11 shrink-0 rounded-full transition ${
                notifications ? 'bg-[#171717]' : 'bg-[#171717]/20'
              }`}
            >
              <span
                className={`absolute top-1 h-4 w-4 rounded-full bg-white transition ${
                  notifications ? 'left-6' : 'left-1'
                }`}
              />
            </span>
          </button>
        </section>

        <section className="rounded-lg p-2">
          <p className="m-0 flex items-center gap-3 px-3 py-3 text-sm font-medium">
            <Info size={18} className="shrink-0" /> 关于
          </p>
          <div className="px-3 pb-3">
            <p className="m-0 text-xs leading-5 text-[#171717]/50">
              品牌：硅宠场域 silifield
            </p>
            <p className="m-0 text-xs leading-5 text-[#171717]/50">
              公司：上海硅宠场域科技有限公司
            </p>
            <div className="mt-1 flex items-center justify-between">
              <p className="m-0 text-xs leading-5 text-[#171717]/50">版本：{version}</p>

            </div>
          </div>
        </section>

        <button
          type="button"
          onClick={signOut}
          className="mt-1 flex items-center justify-center gap-2 rounded-lg bg-[#171717]/5 py-3 text-sm font-medium text-[#b3261e] hover:bg-[#b3261e]/8"
        >
          <LogOut size={17} /> 退出登录
        </button>
      </main>

      {deleting && <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-6">
        <section role="alertdialog" aria-label="删除猫咪" className="w-full max-w-sm rounded-3xl bg-[#fffaf2] p-6">
          <strong>删除「{deleting.name}」？</strong>
          <p className="my-3 text-sm">档案、捏脸和毛色记录将被永久删除，星球上的这只猫也会移除。</p>
          {error && <p role="alert">{error}</p>}
          <div className="flex gap-3">
            <button className="h-11 flex-1 rounded-xl bg-black/5" onClick={() => setDeleting(undefined)}>取消</button>
            <button className="h-11 flex-1 rounded-xl bg-[#a63027] text-white" onClick={() => void deleteCat(deleting)}>确认删除</button>
          </div>
        </section>
      </div>}
      {deviceToRemove && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end">
          <button
            type="button"
            aria-label="关闭"
            onClick={() => setDeviceToRemove(null)}
            className="absolute inset-0 bg-black/40"
          />
          <section className="relative safe-bottom-lg rounded-t-2xl bg-white px-5 pt-4">
            <span className="mx-auto block h-1 w-10 rounded-full bg-[#171717]/15" />
            <div className="mt-4 flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#b3261e]/10 text-[#b3261e]">
                <TriangleAlert size={19} />
              </span>
              <div className="min-w-0">
                <h2 className="m-0 text-base font-semibold">解绑「{deviceToRemove.name}」</h2>
                <p className="m-0 mt-1 text-xs leading-5 text-[#171717]/55">
                  解绑后设备将从账号中移除，本地数据（配网信息、饮水记录）将被清空，
                  且操作不可恢复。
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={async () => {
                if (account && deviceToRemove.kind === 'water' && deviceToRemove.status === 'bound' && supportsLan()) {
                  try {
                    await forgetWater({ account: account.id, sn: deviceToRemove.sn })
                  } catch {
                    window.alert('无法移除局域网凭据，请解锁手机后重试')
                    return
                  }
                }
                removeDevice(deviceToRemove.id)
                setDeviceToRemove(null)
              }}
              className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#b3261e] text-sm font-medium text-white hover:bg-[#b3261e]/85"
            >
              <Trash2 size={16} /> 确认解绑
            </button>
            <button
              type="button"
              onClick={() => setDeviceToRemove(null)}
              className="mt-2 h-10 w-full rounded-lg text-sm font-medium text-[#171717]/55 hover:bg-[#171717]/5"
            >
              取消
            </button>
          </section>
        </div>
      )}

    </>
  )
}
