import { useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { Brush, Eraser, RotateCcw, Undo2, ZoomIn, ZoomOut } from 'lucide-react'
import { useApp } from '../appContext'
import type { Pet, PetGender, View } from '../nav'
import { readPartnerBindings, savePartnerBindings } from '../planet-preview/partners'
import { TopBar } from '../components/TopBar'
import { openCatStudio } from '../cat-studio/stage'
import type { CatStudioStage } from '../cat-studio/stage'
import type { PaintStroke } from '../cat-studio/coat'
import type { Groom } from '../cat-studio/fur'
import type { CatCoat } from '../cat-studio/coatData'
import { createCatStudioGestures } from '../cat-studio/gestures'
import { SculptPanel } from '../cat-studio/SculptPanel'
import { initialShape, isDefaultShape, validShape, type Section, type Shape } from '../cat-studio/shape'
import { CoatPalette } from '../cat-studio/CoatPalette'
import { coatPalette } from '../cat-studio/palette'
import '../cat-studio/palette.css'
import '../cat-studio/workshop.css'

const isFurStroke = (stroke: PaintStroke) => typeof stroke.values().next().value === 'number'
const toolButton = 'cat-studio-glass grid size-11 place-items-center rounded-xl text-[#503322] disabled:opacity-40'
const brushRadius = (size: number) => 0.035 + size * 0.0022
type CyclesView = 'default' | 'face' | 'tail'
const portraitSections: readonly Section[] = ['脸型', '眼睛', '耳朵', '鼻口']
function cyclesView(step: 'base' | 'sculpt' | 'paint', section: Section): CyclesView {
  if (step !== 'sculpt') return 'default'
  if (section === '尾巴') return 'tail'
  return portraitSections.includes(section) ? 'face' : 'default'
}
const readPointer = (event: PointerEvent<HTMLCanvasElement>) => ({
  id: event.pointerId,
  type: event.pointerType,
  button: event.button,
  x: event.clientX,
  y: event.clientY,
})

export default function CatStudio({ entry }: { entry?: Extract<View, { name: 'petCapture' }> }) {
  const { account, pets, navigate, addPet, updatePet } = useApp()
  const pet = pets.find(item => item.id === entry?.petId)
  const [step, setStep] = useState<'base' | 'sculpt' | 'paint'>(entry && account ? 'base' : 'paint')
  const [section, setSection] = useState<Section>('脸型')
  const [shape, setShape] = useState(() => validShape(pet?.coat?.shape) ?? initialShape)
  const [history, setHistory] = useState<Shape[]>([])
  const slideStart = useRef(true)
  const [name, setName] = useState(pet?.name ?? '')
  const [birthday, setBirthday] = useState(pet?.birthday ?? '')
  const [gender, setGender] = useState<PetGender>(pet?.gender ?? 'male')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const savedPet = useRef<Pet>(null)
  const saveLock = useRef(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const stage = useRef<CatStudioStage>(null)
  const initialCoat = useRef<CatCoat>(null)
  const exitDialog = useRef<HTMLDialogElement>(null)
  const strokes = useRef<PaintStroke[]>([])
  const gestures = useRef<ReturnType<typeof createCatStudioGestures>>(null)
  const [mode, setMode] = useState<'paint' | 'erase'>('paint')
  const [hue, setHue] = useState(1)
  const [tone, setTone] = useState(7)
  const [diameter, setDiameter] = useState(45)
  const [eraserDiameter, setEraserDiameter] = useState(45)
  const [strokeCount, setStrokeCount] = useState(0)
  const [furCount, setFurCount] = useState(0)
  const [groomTool, setGroomTool] = useState<Groom['field']>()
  const [furSize, setFurSize] = useState(45)
  const [targetLength, setTargetLength] = useState(90)
  const [targetDensity, setTargetDensity] = useState(95)
  const [cyclesEnabled] = useState(() => {
    if (!entry || !account) return false
    if (entry.petId && !pet) return false
    const initial = validShape(pet?.coat?.shape) ?? initialShape
    return isDefaultShape(initial) && !pet?.coat?.vertices && !pet?.coat?.fur
  })
  const [cyclesDismissed, setCyclesDismissed] = useState(false)
  const [cyclesError, setCyclesError] = useState(false)
  const grooming = step === 'sculpt' && section === '毛发' && groomTool
  const groom = grooming ? { field: grooming, value: grooming === 'length' ? targetLength : targetDensity } : undefined
  function syncStrokes() {
    const count = strokes.current.filter(isFurStroke).length
    setFurCount(count)
    setStrokeCount(strokes.current.length - count)
  }
  function undoBrush(fur: boolean) {
    gestures.current?.flushTap()
    for (let i = strokes.current.length - 1; i >= 0; i--) {
      if (isFurStroke(strokes.current[i]) !== fur) continue
      stage.current?.undo(strokes.current.splice(i, 1)[0])
      break
    }
    syncStrokes()
  }
  const [sizePreview, setSizePreview] = useState<number>()
  const sliderHeld = useRef(false)
  const sizeTimer = useRef<number>(undefined)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)
  const showingCycles = cyclesEnabled && !cyclesDismissed && !cyclesError && status === 'ready'
  const activeCyclesView = cyclesView(step, section)
  const cyclesSource = import.meta.env.BASE_URL + 'cat-studio/cycles/bluewhite-' + activeCyclesView + '.webp'
  const toolSize = grooming ? furSize : mode === 'erase' ? eraserDiameter : diameter
  const radius = brushRadius(toolSize)
  const color = mode === 'erase' ? null : coatPalette[hue][tone]

  useEffect(() => {
    const element = canvas.current
    if (!element) return
    const abort = new AbortController()
    openCatStudio(element, abort.signal, pet?.coat, { transparent: true }).then(editor => {
      if (abort.signal.aborted) { editor.dispose(); return }
      stage.current = editor
      if (entry && account && !validShape(pet?.coat?.shape)) editor.reshape(initialShape)
      initialCoat.current = editor.save()
      gestures.current = createCatStudioGestures(editor, (stroke: PaintStroke) => {
        if (!stroke.size) return
        strokes.current.push(stroke)
        if (strokes.current.length > 20) strokes.current.shift()
        syncStrokes()
      })
      setStatus('ready')
    }).catch(() => {
      if (!abort.signal.aborted) setStatus('error')
    })
    return () => {
      abort.abort()
      gestures.current?.dispose()
      gestures.current = null
      window.clearTimeout(sizeTimer.current)
      stage.current?.dispose()
      stage.current = null
    }
  }, [attempt, pet?.coat, entry, account])

  // Separate undo buffers for the legacy and Blender mesh indices.
  const alternateStrokes = useRef<PaintStroke[]>([])
  function applyShape(next: Shape) {
    setCyclesDismissed(true)
    setShape(next)
    if (stage.current?.reshape(next)) {
      const prior = strokes.current
      strokes.current = alternateStrokes.current
      alternateStrokes.current = prior
      syncStrokes()
    }
  }

  function changeShape(next: Shape, sliding = false) {
    if (status !== 'ready') return
    gestures.current?.flushTap()
    if (!sliding || slideStart.current) setHistory(previous => [...previous.slice(-19), shape])
    slideStart.current = !sliding
    applyShape(next)
  }

  function showSection(next: Section) {
    gestures.current?.flushTap()
    setGroomTool(undefined)
    setSection(next)
    stage.current?.focus(next)
  }

  function selectTool(next: 'paint' | 'erase') {
    if (next === mode) return
    gestures.current?.flushTap()
    window.clearTimeout(sizeTimer.current)
    sliderHeld.current = false
    setSizePreview(undefined)
    setMode(next)
  }

  function previewSize(size: number, held: boolean) {
    window.clearTimeout(sizeTimer.current)
    setSizePreview(stage.current?.brushDiameter(brushRadius(size)))
    if (!held) sizeTimer.current = window.setTimeout(() => setSizePreview(undefined), 1000)
  }

  function releaseSize() {
    if (!sliderHeld.current) return
    sliderHeld.current = false
    previewSize(toolSize, false)
  }

  function leaveWorkshop() {
    if (pet) navigate({ name: 'petProfile', petId: pet.id, returnTo: entry?.returnTo })
    else if (entry) navigate(entry.returnTo ?? { name: 'home' })
    else navigate({ name: account ? 'settings' : 'splash' })
  }

  function goBack() {
    if (saveLock.current) return
    gestures.current?.prepareSave()
    const coatChanged = JSON.stringify(stage.current?.save()) !== JSON.stringify(initialCoat.current)
    const detailsChanged = name.trim() !== (pet?.name ?? '') || birthday !== (pet?.birthday ?? '') || gender !== (pet?.gender ?? 'male')
    if (step === 'sculpt') {
      setStep('base')
      stage.current?.focus()
      return
    }
    if (entry && (coatChanged || detailsChanged || savedPet.current)) {
      exitDialog.current?.showModal()
      return
    }
    leaveWorkshop()
  }

  async function confirm() {
    if (!entry || !account || !stage.current || !name.trim() || saveLock.current || (entry.petId && !pet)) return
    saveLock.current = true
    setSaving(true)
    setSaveError('')
    try {
      const previous = pet ?? savedPet.current
      gestures.current?.prepareSave()
      const coat = stage.current.save()
      const breed = coat.shape?.breed ?? previous?.breed ?? '待填写'
      const next: Pet = previous
        ? { ...previous, name: name.trim(), birthday, gender, breed, coat }
        : { id: 'pet-' + crypto.randomUUID(), name: name.trim(), birthday, gender, breed, coat }
      await (previous ? updatePet(next) : addPet(next))
      savedPet.current = next
      if (entry.bindToPlanet) {
        savePartnerBindings(account.id, { ...readPartnerBindings(account.id), petId: next.id })
      }
      const back = !pet && entry.returnTo?.name !== 'planetPreview'
        ? { name: 'home' as const, locate: { kind: 'pet' as const, id: next.id } }
        : entry.returnTo
      navigate({ name: 'petProfile', petId: next.id, returnTo: back })
    } catch {
      setSaveError(savedPet.current ? '毛色已保存，关联星球失败，请再次确定。' : '毛色未能保存，请释放本机存储空间后重试。')
    } finally {
      saveLock.current = false
      setSaving(false)
    }
  }

  return (
    <div className="cat-studio flex min-h-0 flex-1 flex-col text-[#39291f]">
      <TopBar title={step === 'paint' ? '毛色工坊' : '猫咪捏脸'} onBack={goBack} />
      <main className="mx-auto flex w-full max-w-lg min-h-0 flex-1 flex-col gap-3 overflow-x-hidden overflow-y-auto px-4 safe-bottom">
        <div className={`relative -mx-4 min-h-[230px] shrink-0 ${step === 'sculpt' && section === '毛发' ? 'h-[min(35dvh,310px)]' : entry ? 'h-[min(42dvh,366px)]' : 'h-[min(47dvh,400px)]'}`} data-testid="cat-studio-stage" data-state={status}>
          <canvas
            key={attempt}
            ref={canvas}
            aria-label="可操作的 3D 猫咪模型"
            className={`block size-full touch-none cursor-crosshair select-none ${showingCycles ? 'opacity-0' : ''}`}
            onPointerDown={event => {
              if (showingCycles) setCyclesDismissed(true)
              if (!gestures.current?.down(readPointer(event), { radius, color, groom }, step !== 'paint' && !groom)) return
              event.currentTarget.setPointerCapture(event.pointerId)
            }}
            onPointerMove={event => gestures.current?.move(readPointer(event))}
            onPointerUp={event => gestures.current?.end(readPointer(event))}
            onPointerCancel={event => gestures.current?.end(readPointer(event), true)}
            onLostPointerCapture={event => gestures.current?.end(readPointer(event), true)}
            onContextMenu={event => event.preventDefault()}
          />
          {showingCycles && (
            <img
              src={cyclesSource}
              alt=""
              aria-hidden="true"
              draggable={false}
              data-testid="cat-studio-cycles-preview"
              data-view={activeCyclesView}
              onError={() => setCyclesError(true)}
              className="pointer-events-none absolute inset-0 size-full select-none object-cover"
            />
          )}
          {sizePreview !== undefined && (
            <div aria-hidden="true" data-testid="cat-studio-size-preview"
              className={`pointer-events-none absolute top-1/2 left-1/2 -translate-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_#4b3425,inset_0_0_0_1px_#4b3425] ${mode === 'erase' ? 'border-dashed' : ''}`}
              style={{ width: sizePreview, aspectRatio: '1' }}
            />
          )}
          {status === 'loading' && <p role="status" className="absolute inset-0 grid place-items-center text-sm">正在打开猫咪模型</p>}
          {status === 'error' && (
            <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3">
              <p className="m-0 text-sm">暂时无法打开猫咪模型</p>
              <button type="button" className="min-h-11 rounded-xl bg-[#533725] px-5 text-white" onClick={() => {
                setStatus('loading')
                setAttempt(value => value + 1)
              }}>重新载入</button>
            </div>
          )}
          {status === 'ready' && (
            <>
              <p className="pointer-events-none absolute top-3 left-5 m-0 text-xs text-[#685343]">{showingCycles ? 'Cycles 渲染预览 · 触摸进入实时互动' : grooming ? '单指修毛 · 双指旋转或缩放 · 双击回正' : step === 'paint' ? '双指旋转/缩放 · 双击回正' : '滑动旋转 · 双指缩放'}</p>
              <div className="absolute right-4 bottom-11 flex gap-1.5" aria-label="视角操作" role="group">
                <button className={toolButton} type="button" aria-label="缩小模型" onClick={() => { setCyclesDismissed(true); gestures.current?.flushTap(); stage.current?.zoom(1.23) }}><ZoomOut size={18} /></button>
                <button className={toolButton} type="button" aria-label="放大模型" onClick={() => { setCyclesDismissed(true); gestures.current?.flushTap(); stage.current?.zoom(0.81) }}><ZoomIn size={18} /></button>
                <button className={toolButton} type="button" aria-label="复位视角" onClick={() => { setCyclesDismissed(true); gestures.current?.flushTap(); stage.current?.resetView() }}><RotateCcw size={17} /></button>
              </div>
            </>
          )}
        </div>

        {step !== 'paint' ? (
          <SculptPanel grooming={!!grooming} shape={shape} disabled={status !== 'ready'} section={step === 'sculpt' ? section : undefined}
            onSection={showSection} onChange={changeShape} onSlideStart={() => { slideStart.current = true }}
            reset={() => changeShape(validShape(pet?.coat?.shape) ?? initialShape)}
            undo={history.length ? () => {
              const prior = history[history.length - 1]
              setHistory(history.slice(0, -1))
              applyShape(prior)
              slideStart.current = true
            } : undefined}
          >
            {step === 'sculpt' && section === '毛发' && (
              <section aria-label="局部修毛" className="mt-1 border-t border-[#946f49]/20 pt-1">
                <div className="flex items-center justify-between">
                  <strong className="text-sm">局部修毛</strong>
                  <button type="button" className="flex min-h-10 items-center gap-1 text-xs disabled:opacity-40" disabled={!furCount}
                    onClick={() => undoBrush(true)}><Undo2 size={15} /> 撤销修毛</button>
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {([['全局调整', undefined], ['毛长笔', 'length'], ['密度笔', 'density'], ['还原笔', 'reset']] as const).map(([label, field]) =>
                    <button key={label} type="button" className="sculpt-choice text-xs" aria-pressed={field === groomTool}
                      onClick={() => { gestures.current?.flushTap(); setGroomTool(field) }}>{label}</button>)}
                </div>
                {groom && <>
                  {groom.field !== 'reset' && <label className="flex min-h-10 items-center gap-2 text-xs">
                    <span className="w-20">{groom.field === 'length' ? '目标毛长' : '目标密度'}</span>
                    <input type="range" min="0" max="100" aria-label={groom.field === 'length' ? '目标毛长' : '目标密度'} value={groom.value}
                      className="min-w-0 flex-1 touch-none accent-[#996035]"
                      onChange={e => (groom.field === 'length' ? setTargetLength : setTargetDensity)(+e.target.value)} />
                    <span className="w-7 text-right tabular-nums">{groom.value}</span>
                  </label>}
                  <label className="flex min-h-10 items-center gap-2 text-xs">
                    <span className="w-20">修毛笔大小</span>
                    <input type="range" aria-label="修毛笔大小" value={furSize} min="1" max="100"
                      className="min-w-0 flex-1 touch-none accent-[#996035]"
                      onChange={e => { setFurSize(+e.target.value); previewSize(+e.target.value, false) }} />
                    <span className="w-7 text-right tabular-nums">{furSize}</span>
                  </label>
                </>}
              </section>
            )}
          </SculptPanel>
        ) : (
          <>
            <div className="cat-studio-glass cat-studio-tools relative -mt-12 shrink-0 rounded-[1.4rem] px-3 pt-2 pb-1">
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#6b4831]/7 p-1" role="group" aria-label="模型工具">
                {([{ id: 'paint', label: '画笔', icon: Brush }, { id: 'erase', label: '橡皮擦', icon: Eraser }] as const).map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={mode === id}
                    disabled={status !== 'ready'}
                    className={`flex min-h-11 items-center justify-center gap-2 rounded-lg text-sm font-semibold ${mode === id ? 'bg-[#704a2e]/90 text-[#fffaf1]' : 'text-[#523823]'}`}
                    onClick={() => selectTool(id)}
                  ><Icon size={17} aria-hidden="true" /> {label}</button>
                ))}
              </div>

              <section aria-label="画笔设置" className="shrink-0 pb-1">
                <div className="flex items-center justify-between">
                  <h2 className="m-0 text-sm font-semibold">{mode === 'paint' ? '256 色盘' : '擦除涂色'} <span className="ml-1 text-xs font-normal text-[#685343]">{mode === 'paint' ? '拖动选色' : '恢复底色'}</span></h2>
                  <button className={toolButton} type="button" aria-label="撤销上一笔" disabled={!strokeCount} onClick={() => undoBrush(false)}><Undo2 size={18} /></button>
                </div>
                {mode === 'paint' && <CoatPalette hue={hue} tone={tone} onHueChange={setHue} onToneChange={setTone} />}
                <label className="mt-2 flex min-h-10 items-center gap-3 text-sm font-semibold">
                  <span className="shrink-0">{mode === 'erase' ? '橡皮擦大小' : '画笔粗细'}</span>
                  <input type="range" aria-label={mode === 'erase' ? '橡皮擦大小' : '画笔粗细'} min="1" max="100" value={toolSize}
                    disabled={status !== 'ready'}
                    onPointerDown={() => { sliderHeld.current = true }}
                    onPointerUp={releaseSize}
                    onPointerCancel={releaseSize}
                    onPointerLeave={releaseSize}
                    onChange={event => {
                      const size = Number(event.target.value)
                      const updateSize = mode === 'erase' ? setEraserDiameter : setDiameter
                      updateSize(size)
                      previewSize(size, sliderHeld.current)
                    }}
                    className="min-w-0 flex-1 touch-none accent-[#6f4933]" />
                  <span aria-hidden="true" className="min-w-7 text-right tabular-nums">{toolSize}</span>
                </label>
              </section>
            </div>
            {entry && (
              <section aria-label="猫咪资料" className="cat-studio-glass grid shrink-0 gap-3 rounded-xl p-3 text-sm">
                <label className="grid min-w-0 gap-1">昵称
                  <input value={name} maxLength={30} placeholder="比如：咪咪" onChange={event => setName(event.target.value)}
                    onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }}
                    className="w-full rounded-lg border border-[#553725]/15 bg-white p-2" />
                </label>
                <label className="grid min-w-0 gap-1">生日
                  <input type="date" value={birthday} onChange={event => setBirthday(event.target.value)}
                    className="w-full min-w-0 rounded-lg border border-[#553725]/15 bg-white p-2" />
                </label>
                <div role="group" aria-label="性别" className="grid grid-cols-2 gap-2">
                  {([{ value: 'male', label: '弟弟' }, { value: 'female', label: '妹妹' }] as const).map(option => (
                    <button type="button" key={option.value} aria-pressed={gender === option.value}
                      className={`min-h-10 rounded-lg border border-[#553725]/20 ${gender === option.value ? 'bg-[#eee0cc]' : ''}`}
                      onClick={() => setGender(option.value)}>{option.label}</button>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </main>
      {entry && (
        <footer className="cat-studio-footer shrink-0 px-4 pt-2 safe-bottom">
          {saveError && <p role="alert" className="m-0 pb-1 text-sm text-red-800">{saveError}</p>}
          {step !== 'paint' ? (
            <button type="button" disabled={status !== 'ready'} className="min-h-11 w-full rounded-xl bg-[#583a28] text-sm font-semibold text-white"
              onClick={() => {
                if (step === 'base') {
                  stage.current?.reshape(shape)
                  setStep('sculpt')
                  showSection(section)
                } else {
                  gestures.current?.prepareSave()
                  setStep('paint')
                  stage.current?.focus()
                }
              }}>{step === 'base' ? '开始捏脸' : '进入毛色工坊'}</button>
          ) : (
            <div className="flex gap-2">
              <button disabled={saving} className="shrink-0 px-2 text-sm" onClick={() => {
                gestures.current?.prepareSave()
                setStep('base')
                stage.current?.focus()
              }}>调整造型</button>
              <button type="button" disabled={status !== 'ready' || !name.trim() || saving}
                onClick={() => { void confirm() }}
                className="min-h-11 w-full rounded-xl bg-[#583a28] text-sm font-semibold text-[#fffaf1] disabled:opacity-45">
                {saving ? '保存中…' : '确定'}
              </button>
            </div>
          )}
        </footer>
      )}
      {entry && (
        <dialog ref={exitDialog} aria-labelledby="coat-exit-title" aria-describedby="coat-exit-detail"
          onCancel={event => { if (saveLock.current) event.preventDefault() }}
          className="cat-studio-exit m-auto rounded-3xl p-5 text-[#39291f]">
          <h2 id="coat-exit-title" className="m-0 text-lg font-semibold">还有修改未保存</h2>
          <p id="coat-exit-detail" className="my-3 text-sm leading-relaxed">
            点「确定」保存修改，或点「取消」返回工坊。
            {!name.trim() && '请先填写猫咪昵称。'}
          </p>
          {saveError && <p role="alert" className="mb-3 text-sm text-red-800">{saveError}</p>}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={saving} onClick={() => exitDialog.current?.close()}
              className="min-h-11 rounded-xl bg-[#6b4831]/10 text-sm font-semibold disabled:opacity-45">取消</button>
            <button type="button" disabled={status !== 'ready' || !name.trim() || saving} onClick={() => { void confirm() }}
              className="min-h-11 rounded-xl bg-[#583a28] text-sm font-semibold text-[#fffaf1] disabled:opacity-45">
              {saving ? '保存中…' : '确定'}
            </button>
          </div>
          <button type="button" disabled={saving} onClick={leaveWorkshop}
            className="mt-2 min-h-11 w-full text-sm text-[#774537] disabled:opacity-45">放弃修改并退出</button>
        </dialog>
      )}
    </div>
  )
}
