import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AppContext } from './appContext'
import type { AppApi } from './appContext'
import { readStoredAccount } from './auth'
import type { Pet, View } from './nav'
import { migrateLegacyWorkspace, readStoredDevices, readStoredPets } from './storage'
import CatStudio from './views/CatStudio'
import './index.css'

type StudioBridge = {
  postMessage: (message: Record<string, unknown>) => void
}

function studioBridge(): StudioBridge | undefined {
  return (window as Window & {
    webkit?: { messageHandlers?: { studioBridge?: StudioBridge } }
  }).webkit?.messageHandlers?.studioBridge
}

const account = readStoredAccount()
if (account) migrateLegacyWorkspace(account.id)
const devices = account ? readStoredDevices([], account.id) : []
const pets = account ? readStoredPets(account.id) : []
const params = new URLSearchParams(location.search)
const requestedCatId = params.get('catId') || undefined
const entry: Extract<View, { name: 'petCapture' }> = {
  name: 'petCapture',
  petId: requestedCatId,
  bindToPlanet: !requestedCatId && pets.length === 0,
}

function captureStudioAvatar(): string {
  try {
    const cyclesImg = document.querySelector<HTMLImageElement>('img[data-testid="cat-studio-cycles-preview"]')
    const source: CanvasImageSource | null = (cyclesImg && cyclesImg.complete && cyclesImg.naturalWidth > 0)
      ? cyclesImg
      : document.querySelector<HTMLCanvasElement>('[data-testid="cat-studio-stage"] canvas')
    if (!source) return ''
    const sw = source instanceof HTMLImageElement ? source.naturalWidth : source.width
    const sh = source instanceof HTMLImageElement ? source.naturalHeight : source.height
    if (!sw || !sh) return ''
    const out = document.createElement('canvas')
    out.width = 256
    out.height = 256
    const ctx = out.getContext('2d')
    if (!ctx) return ''
    ctx.fillStyle = '#efe7d9'
    ctx.fillRect(0, 0, 256, 256)
    const side = Math.min(sw, sh)
    const sx = (sw - side) / 2
    const sy = Math.max(0, (sh - side) * 0.35)
    ctx.drawImage(source, sx, sy, side, side, 0, 0, 256, 256)
    const dataUrl = out.toDataURL('image/png')
    const comma = dataUrl.indexOf(',')
    return comma >= 0 ? dataUrl.slice(comma + 1) : ''
  } catch {
    return ''
  }
}

let didSave = false

const postSave = (pet: Pet, existingId?: string) => {
  didSave = true
  studioBridge()?.postMessage({
    kind: 'save',
    catId: existingId ?? pet.id,
    name: pet.name,
    gender: pet.gender,
    breed: pet.breed,
    birthday: pet.birthday,
    coatJSON: pet.coat ? JSON.stringify(pet.coat) : '',
    avatarBase64: captureStudioAvatar(),
  })
}

const api: AppApi = {
  view: entry,
  navigate: () => {
    if (didSave) return
    studioBridge()?.postMessage({ kind: 'close' })
  },
  devices,
  addDevice: () => {},
  removeDevice: () => {},
  pets,
  addPet: async (pet) => {
    postSave(pet)
  },
  updatePet: async (pet) => {
    postSave(pet, pet.id)
  },
  removePet: async () => {},
  updateDevice: () => {},
  account,
  signIn: () => {},
  updateAccount: () => {},
  signOut: () => {},
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppContext.Provider value={api}>
      <div className="app-shell relative flex flex-col bg-[#f7f7f8] text-[#171717]">
        <CatStudio entry={entry} />
      </div>
    </AppContext.Provider>
  </StrictMode>,
)
