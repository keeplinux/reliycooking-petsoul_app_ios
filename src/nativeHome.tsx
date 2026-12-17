import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AppContext } from './appContext'
import type { AppApi } from './appContext'
import { readStoredAccount } from './auth'
import type { PlanetRoute } from './nav'
import { migrateLegacyWorkspace, readStoredDevices, readStoredPets } from './storage'
import PlanetPreview from './views/PlanetPreview'
import './index.css'

// Route B's WKWebView only shows home. Keep the same app-shell/CSS wrapper as the
// web App, but avoid statically importing the settings, scan, studio and other
// full-app views. Native SwiftUI owns those pages.
const account = readStoredAccount()
if (account) migrateLegacyWorkspace(account.id)
const devices = account ? readStoredDevices([], account.id) : []
const pets = account ? readStoredPets(account.id) : []
const route: PlanetRoute = { name: 'home' }

const api: AppApi = {
  view: route,
  navigate: () => {},
  devices,
  addDevice: () => {},
  removeDevice: () => {},
  pets,
  addPet: async () => {},
  updatePet: async () => {},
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
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div className="absolute inset-0 flex flex-col bg-[#ece6d9]">
            <PlanetPreview route={route} visible />
          </div>
        </div>
      </div>
    </AppContext.Provider>
  </StrictMode>,
)
