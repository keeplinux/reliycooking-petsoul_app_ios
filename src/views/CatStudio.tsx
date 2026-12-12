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
import type { CatCoat } from '../cat-studio/coatData'
import { createCatStudioGestures } from '../cat-studio/gestures'
import { CoatPalette } from '../cat-studio/CoatPalette'
import { coatPalette } from '../cat-studio/palette'
import '../cat-studio/palette.css'
import '../cat-studio/workshop.css'

const toolButton = 'cat-studio-glass grid size-11 place-items-center rounded-xl text-[#503322] disabled:opacity-40'
const brushRadius = (size: number) => 0.035 + size * 0.0022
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
  const [sizePreview, setSizePreview] = useState<number>()
  const sliderHeld = useRef(false)
  const sizeTimer = useRef<number>(undefined)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)
  const toolSize = mode === 'erase' ? eraserDiameter : diameter
  const radius = brushRadius(toolSize)
  const color = mode === 'erase' ? null : coatPalette[hue][tone]

  useEffect(() => {
    const element = canvas.current
    if (!element) return
    const abort = new AbortController()
    openCatStudio(element, abort.signal, pet?.coat, { transparent: true }).then(editor => {
      if (abort.signal.aborted) { editor.dispose(); return }
      stage.current = editor
      initialCoat.current = editor.save()
      gestures.current = createCatStudioGestures(editor, (stroke: PaintStroke) => {
        if (!stroke.size) return
        strokes.current.push(stroke)
        if (strokes.current.length > 20) strokes.current.shift()
        setStrokeCount(strokes.current.length)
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
  }, [attempt, pet?.coat])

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
    const coatChanged = stage.current?.save().vertices !== initialCoat.current?.vertices
    const detailsChanged = !pet && Boolean(name.trim() || birthday || gender !== 'male')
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
      const next: Pet = previous
        ? { ...previous, coat }
        : { id: 'pet-' + crypto.randomUUID(), name: name.trim(), birthday, gender, breed: '待填写', coat }
      await (previous ? updatePet(next) : addPet(next))
      savedPet.current = next
      if (entry.bindToPlanet) {
        savePartnerBindings(account.id, { ...readPartnerBindings(account.id), petId: next.id })
      }
      navigate({ name: 'petProfile', petId: next.id, returnTo: entry.returnTo })
    } catch {
      setSaveError(savedPet.current ? '毛色已保存，关联星球失败，请再次确定。' : '毛色未能保存，请释放本机存储空间后重试。')
    } finally {
      saveLock.current = false
      setSaving(false)
    }
  }

  return (
    <div className="cat-studio flex min-h-0 flex-1 flex-col text-[#39291f]">
      <TopBar title="毛色工坊" onBack={goBack} />
      <main className="mx-auto flex w-full max-w-lg min-h-0 flex-1 flex-col gap-3 overflow-x-hidden overflow-y-auto px-4 safe-bottom">
        <div className={`relative -mx-4 min-h-[230px] shrink-0 ${entry ? 'h-[min(42dvh,366px)]' : 'h-[min(47dvh,400px)]'}`} data-testid="cat-studio-stage" data-state={status}>
          <canvas
            key={attempt}
            ref={canvas}
            aria-label="可操作的 3D 猫咪模型"
            className="block size-full touch-none cursor-crosshair select-none"
            onPointerDown={event => {
              if (!gestures.current?.down(readPointer(event), { radius, color })) return
              event.currentTarget.setPointerCapture(event.pointerId)
            }}
            onPointerMove={event => gestures.current?.move(readPointer(event))}
            onPointerUp={event => gestures.current?.end(readPointer(event))}
            onPointerCancel={event => gestures.current?.end(readPointer(event), true)}
            onLostPointerCapture={event => gestures.current?.end(readPointer(event), true)}
            onContextMenu={event => event.preventDefault()}
          />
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
              <p className="pointer-events-none absolute top-3 left-5 m-0 text-xs text-[#685343]">双指旋转/缩放 · 双击回正</p>
              <div className="absolute right-4 bottom-11 flex gap-1.5" aria-label="视角操作" role="group">
                <button className={toolButton} type="button" aria-label="缩小模型" onClick={() => { gestures.current?.flushTap(); stage.current?.zoom(1.23) }}><ZoomOut size={18} /></button>
                <button className={toolButton} type="button" aria-label="放大模型" onClick={() => { gestures.current?.flushTap(); stage.current?.zoom(0.81) }}><ZoomIn size={18} /></button>
                <button className={toolButton} type="button" aria-label="复位视角" onClick={() => { gestures.current?.flushTap(); stage.current?.resetView() }}><RotateCcw size={17} /></button>
              </div>
            </>
          )}
        </div>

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
              <button className={toolButton} type="button" aria-label="撤销上一笔" disabled={!strokeCount} onClick={() => {
                gestures.current?.flushTap()
                const stroke = strokes.current.pop()
                if (stroke) stage.current?.undo(stroke)
                setStrokeCount(strokes.current.length)
              }}><Undo2 size={18} /></button>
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
        {entry && !pet && (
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
      </main>
      {entry && (
        <footer className="cat-studio-footer shrink-0 px-4 pt-2 safe-bottom">
          {saveError && <p role="alert" className="m-0 pb-1 text-sm text-red-800">{saveError}</p>}
          <button type="button" disabled={status !== 'ready' || !name.trim() || saving}
            onClick={() => { void confirm() }}
            className="min-h-11 w-full rounded-xl bg-[#583a28] text-sm font-semibold text-[#fffaf1] disabled:opacity-45">
            {saving ? '保存中…' : '确定'}
          </button>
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
