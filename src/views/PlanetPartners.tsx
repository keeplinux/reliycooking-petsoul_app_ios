import { Cat, ChevronRight, Droplets, X } from 'lucide-react'
import type { Device, Pet } from '../nav'

export type PartnerMode = 'all' | 'pet' | 'station'

const statusLabels: Record<Device['status'], string> = {
  bound: '已配网',
  pending: '待配网',
  unbound: '未绑定',
}

export function PlanetPartners({
  mode, signedIn, pets, devices, routinePetId, stationDeviceId, canLocateStation, error,
  onClose, onLogin, onPet, onDevice, onConfigure, onAddPet, onScan, onLocateStation,
}: {
  mode: PartnerMode
  signedIn: boolean
  pets: Pet[]
  devices: Device[]
  routinePetId?: string
  stationDeviceId?: string
  canLocateStation: boolean
  error: string
  onClose: () => void
  onLogin: () => void
  onPet: (id: string) => void
  onDevice: (id: string) => void
  onConfigure: (mode: 'pet' | 'station') => void
  onAddPet: () => void
  onScan: () => void
  onLocateStation: () => void
}) {
  const title = mode === 'pet' ? '选择行程猫' : mode === 'station' ? '选择饮水舱设备' : '星球伙伴'
  const shownDevices = mode === 'station' ? devices.filter(device => device.productId === 'smart-water') : devices

  return (
    <section className="planet-lab__panel planet-lab__partners" id="planet-partners" aria-labelledby="planet-partners-title">
      <div className="planet-lab__panel-top">
        <h2 id="planet-partners-title">{title}</h2>
        <button className="planet-lab__round" type="button" aria-label="关闭伙伴面板" onClick={onClose}><X size={16} /></button>
      </div>
      {error && <p className="planet-lab__partner-hint" role="alert">{error}</p>}
      {!signedIn ? <>
        <p className="planet-lab__partner-hint">登录后查看你的宠物档案和设备。</p>
        <button className="planet-lab__partner-link" type="button" onClick={onLogin}>去登录</button>
      </> : <>
        {mode !== 'station' && <div className="planet-lab__partner-group" role="group" aria-label="宠物档案">
          {mode === 'all' ? <div className="planet-lab__partner-group-title">
            <h3>宠物档案</h3>
            {pets.length > 0 && <button className="planet-lab__partner-link" type="button" onClick={() => onConfigure('pet')}>{routinePetId ? '更换行程猫' : '设置行程猫'}</button>}
          </div> : pets.length > 0 && <p className="planet-lab__partner-hint">选定后，点行程里的小猫就能打开它的档案。</p>}
          {pets.map(pet => <button className="planet-lab__partner-row" type="button" key={pet.id} onClick={() => onPet(pet.id)}>
            <span className="planet-lab__partner-icon"><Cat size={17} /></span>
            <span><strong>{pet.name}</strong><small>{pet.id === routinePetId ? '行程猫' : pet.breed || '宠物档案'}</small></span>
            <ChevronRight size={16} />
          </button>)}
          {!pets.length && <>
            <p className="planet-lab__partner-hint">还没有宠物档案。</p>
            <button className="planet-lab__partner-link" type="button" onClick={onAddPet}>录入宠物</button>
          </>}
        </div>}
        {mode !== 'pet' && <div className="planet-lab__partner-group" role="group" aria-label="设备">
          {mode === 'all' ? <div className="planet-lab__partner-group-title">
            <h3>设备</h3>
            <div>
              {canLocateStation && <button className="planet-lab__partner-link" type="button" onClick={onLocateStation}>找到饮水舱</button>}
              {stationDeviceId && <button className="planet-lab__partner-link" type="button" onClick={() => onConfigure('station')}>更换饮水舱设备</button>}
            </div>
          </div> : shownDevices.length > 0 && <p className="planet-lab__partner-hint">为草地上的饮水舱选择对应的设备。</p>}
          {shownDevices.map(device => <button className="planet-lab__partner-row" type="button" key={device.id} onClick={() => onDevice(device.id)}>
            <span className="planet-lab__partner-icon planet-lab__partner-icon--device"><Droplets size={17} /></span>
            <span><strong>{device.name}</strong><small>{statusLabels[device.status]} · {device.sn}</small></span>
            <ChevronRight size={16} />
          </button>)}
          {!shownDevices.length && <>
            <p className="planet-lab__partner-hint">{mode === 'station' ? '还没有可关联的饮水舱。' : '还没有设备。'}</p>
            <button className="planet-lab__partner-link" type="button" onClick={onScan}>扫码绑定设备</button>
          </>}
        </div>}
      </>}
    </section>
  )
}
