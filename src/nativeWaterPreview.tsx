import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { WaterStationPreview } from './components/WaterStationPreview'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <div className="h-screen w-screen overflow-hidden touch-none select-none bg-[#e9e5da]">
      <WaterStationPreview fullArea />
    </div>
  </StrictMode>,
)
