import { Fragment, useState } from 'react'
import { Camera, ChevronRight, Droplets, House, ScanFace } from 'lucide-react'
import { useApp } from '../appContext'
import { TopBar } from '../components/TopBar'
import { WaterStationPreview } from '../components/WaterStationPreview'
import { products, waterStationProduct } from '../catalog'
import type { Product } from '../nav'

const waterStationFeatures = [
  { icon: Droplets, title: '内嵌式防飞溅', description: '饮水盘收进舱体，减少猫咪饮水时的飞溅。' },
  { icon: Camera, title: '全天超清监控', description: '全天捕捉猫咪饮水画面，记录饮水状态。' },
  { icon: ScanFace, title: '猫咪数字孪生', description: '采集猫咪外观信息，用于构建它的数字孪生体。' },
]

const companionProducts = products.filter(product => product.id !== waterStationProduct.id)

export function Mall() {
  const { navigate } = useApp()
  const openPurchase = (id: string) => navigate({ name: 'purchase', productId: id })

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[#f7f4ed] text-[#2d251e]">
      <TopBar title="探针" onBack={() => navigate({ name: 'home' })} />
      <main className="min-h-0 flex-1 overflow-y-auto safe-bottom">
        <div className="mx-auto max-w-xl px-4 pt-5 pb-3">
          <section aria-labelledby="water-station-title">
            <h2 id="water-station-title" className="m-0 mb-3 text-[28px] leading-tight font-semibold">{waterStationProduct.name}</h2>
            <WaterStationPreview />

            <ul className="m-0 mt-4 list-none divide-y divide-[#4c3829]/10 rounded-2xl border border-[#4c3829]/10 bg-[#fffcf6] px-4">
              {waterStationFeatures.map(({ icon: Icon, title, description }) => (
                <li key={title} className="flex gap-3 py-2.5">
                  <Icon size={19} aria-hidden="true" className="mt-0.5 shrink-0 text-[#825734]" />
                  <div>
                    <h3 className="m-0 text-sm font-semibold">{title}</h3>
                    <p className="m-0 mt-0.5 text-[13px] leading-snug text-[#625348]">{description}</p>
                  </div>
                </li>
              ))}
            </ul>

            <button type="button" onClick={() => openPurchase(waterStationProduct.id)} className="mt-3 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-[#493526] px-4 text-sm font-semibold text-[#fffaf1]">
              查看购买渠道 <ChevronRight size={17} aria-hidden="true" />
            </button>
          </section>

          <section aria-labelledby="companion-products-title" className="mt-7">
            <h2 id="companion-products-title" className="m-0 mb-3 text-xl font-semibold">更多产品</h2>
            <div className="grid gap-3">
              {companionProducts.map(product => (
                <Fragment key={product.id}>
                  <ProductCard product={product} onPurchase={() => openPurchase(product.id)} />
                  {product.id === 'smart-feeder' && <CatHouseCard />}
                </Fragment>
              ))}
            </div>
          </section>
        </div>
      </main>
    </div>
  )
}

function ProductCard({ product, onPurchase }: { product: Product; onPurchase: () => void }) {
  const [variantIndex, setVariantIndex] = useState(0)
  const variant = product.variants[variantIndex]

  return (
    <article className="grid grid-cols-[76px_minmax(0,1fr)] items-start gap-3 rounded-2xl border border-[#4c3829]/10 bg-[#fffcf6] p-3">
      <div className="grid aspect-square place-items-center rounded-xl" style={{ backgroundColor: variant.bg }}>
        <img src={product.image} alt="" loading="lazy" className="size-14 object-contain" />
      </div>
      <div className="min-w-0">
        <h3 className="m-0 text-base font-semibold">{product.name}</h3>
        <p className="m-0 mt-0.5 text-[13px] leading-snug text-[#625348]">{product.description}</p>
        <select
          aria-label={product.name + '型号与配色'}
          value={variantIndex}
          onChange={event => setVariantIndex(Number(event.target.value))}
          className="mt-2 min-h-9 w-full rounded-lg border border-[#4c3829]/15 bg-white px-2 text-[#493526]"
        >
          {product.variants.map(({ model, color }, index) => (
            <option key={model + color} value={index}>{model} · {color}</option>
          ))}
        </select>
        <button type="button" aria-label={'查看' + product.name + '购买渠道'} onClick={onPurchase} className="mt-0.5 flex min-h-9 items-center gap-0.5 text-sm font-semibold text-[#755038]">
          查看购买渠道 <ChevronRight size={15} aria-hidden="true" />
        </button>
      </div>
    </article>
  )
}

function CatHouseCard() {
  return (
    <article className="grid grid-cols-[76px_minmax(0,1fr)] items-start gap-3 rounded-2xl border border-[#4c3829]/10 bg-[#fffcf6] p-3">
      <div className="grid aspect-square place-items-center rounded-xl bg-[#eee5d6] text-[#825734]">
        <House size={32} strokeWidth={1.4} aria-hidden="true" />
      </div>
      <div>
        <h3 className="m-0 text-base font-semibold">智能猫窝</h3>
        <p className="m-0 mt-0.5 text-[13px] leading-snug text-[#625348]">半封闭休息空间，规划感知窝内温湿度和猫咪进出，方便查看日常休息情况。</p>
        <p className="m-0 mt-1.5 text-xs text-[#755038]">产品规划中</p>
      </div>
    </article>
  )
}
