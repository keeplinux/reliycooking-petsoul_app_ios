import { useEffect, useRef } from 'react'
import { Cake, MapPin, Plus } from 'lucide-react'
import { useApp } from '../appContext'
import { TopBar } from '../components/TopBar'
import { openCatStudio } from '../cat-studio/stage'
import type { Pet, PlanetRoute } from '../nav'

/** 已录入宠物的档案页：标题为宠物名，展示 3D 形象回传模型与录入资料 */
export function PetProfileView({ petId, returnTo }: { petId: string; returnTo?: PlanetRoute }) {
  const { navigate, pets } = useApp()
  const pet = pets.find((item) => item.id === petId)
  const modelPressed = useRef(false)
  const goBack = () => navigate(returnTo ?? { name: 'home' })

  if (!pet) {
    return (
      <>
        <TopBar title="宠物档案" onBack={goBack} />
        <main className="flex flex-1 items-center justify-center p-4">
          <p className="m-0 text-sm text-[#171717]/45">宠物不存在或已删除</p>
        </main>
      </>
    )
  }

  return (
    <>
      <TopBar title={pet.name} onBack={goBack} />
      <main className="flex flex-1 flex-col gap-4 overflow-y-auto p-4 safe-bottom">
        <button type="button" aria-label="编辑猫咪 3D 形象"
          onPointerDown={() => { modelPressed.current = true }}
          onPointerCancel={() => { modelPressed.current = false }}
          onClick={event => {
            // The canvas can navigate on pointer-up before WebKit dispatches its click.
            if (event.detail !== 0 && !modelPressed.current) return
            modelPressed.current = false
            navigate({ name: 'petCapture', petId: pet.id, returnTo })
          }}
          className="relative flex aspect-square w-full max-w-sm flex-col overflow-hidden self-center rounded-2xl border border-[#5c4530]/15 bg-[#eee6d8]">
          <PetModelStage pet={pet} />
          <span className="pointer-events-none absolute inset-x-0 bottom-3 mx-auto w-fit rounded-full bg-[#fffaf1] px-3 py-1 text-sm">点击形象调整造型和毛色</span>
        </button>

        <button type="button" className="flex min-h-11 w-full max-w-sm items-center justify-center gap-2 self-center rounded-xl bg-[#805535] text-sm font-semibold text-white"
          onClick={() => navigate({ name: 'home', locate: { kind: 'pet', id: pet.id } })}>
          <MapPin size={16} /> 在星球找到它
        </button>
        <section className="flex w-full max-w-sm flex-col self-center rounded-lg bg-[#171717]/3 p-4">
          <p className="m-0 flex items-center gap-2 text-sm font-medium">
            <Cake size={16} /> {pet.birthday || '生日未填写'}
          </p>
          <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-[#171717]/55">
            <span>性别：{pet.gender === 'male' ? '弟弟 ♂' : '妹妹 ♀'}</span>
            <span>模板：{pet.breed}</span>
            <span>模型编号：{pet.id.slice(-6).toUpperCase()}</span>
            <span>{pet.coat ? '毛色：工坊定制' : '毛色：待设计'}</span>
          </div>
        </section>

        <button
          type="button"
          onClick={() => navigate({ name: 'petCapture', returnTo })}
          className="flex h-11 w-full max-w-sm items-center justify-center gap-2 self-center rounded-lg bg-[#171717] text-sm font-medium text-white hover:bg-[#171717]/85"
        >
          <Plus size={16} /> 添加新宠物
        </button>
      </main>
    </>
  )
}

function PetModelStage({ pet }: { pet: Pet }) {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const element = canvas.current
    if (!element) return
    const abort = new AbortController()
    let scene: Awaited<ReturnType<typeof openCatStudio>> | undefined
    void openCatStudio(element, abort.signal, pet.coat).then(value => {
      if (abort.signal.aborted) value.dispose()
      else {
        scene = value
        element.dataset.state = 'ready'
      }
    }).catch(() => {
      if (!abort.signal.aborted) element.dataset.state = 'error'
    })
    return () => { abort.abort(); scene?.dispose() }
  }, [pet.coat])

  return <canvas ref={canvas} aria-hidden="true" data-testid="pet-profile-model" className="pointer-events-none block size-full" />
}
