import { RotateCcw, Undo2 } from 'lucide-react'
import { bodies, breeds, sections, valueOf, type Section, type Shape } from './shape'

export function SculptPanel({ shape, disabled, section, onSection, onChange, onSlideStart, undo, reset, grooming, children }: {
  grooming?: boolean
  children?: import('react').ReactNode
  shape: Shape
  disabled: boolean
  section?: Section
  onSection: (section: Section) => void
  onChange: (shape: Shape, sliding?: boolean) => void
  onSlideStart: () => void
  undo?: () => void
  reset: () => void
}) {
  return (
    <fieldset disabled={disabled} className="cat-studio-glass min-w-0 cat-studio-tools relative -mt-12 shrink-0 rounded-3xl p-3 text-sm">
      <div className="flex items-center justify-between">
        <h2 className="m-0 font-semibold">{section ? '局部微调' : '基础体型'}</h2>
        <div className="flex gap-2">
          <button className="grid size-10 place-items-center disabled:opacity-35" aria-label="撤销造型" disabled={!undo} onClick={undo}><Undo2 size={18} /></button>
          <button className="grid size-10 place-items-center" aria-label="重置造型" onClick={reset}><RotateCcw size={18} /></button>
        </div>
      </div>
      {!section ? (
        <>
          <div className="grid grid-cols-3 gap-2">
            {bodies.map((body, index) => <button key={body} className="sculpt-choice flex flex-col items-center pb-1" aria-pressed={body === shape.body}
              onClick={() => onChange({ ...shape, body })}>
              <img alt="" className="size-14" src={import.meta.env.BASE_URL + 'cat-templates/' + index + '.png'} />
              {body}
            </button>)}
          </div>
          <h2 className="my-3 font-semibold">模板库</h2>
          <div className="grid grid-flow-col grid-rows-1 gap-2 overflow-x-auto pb-2">
            {(Object.keys(breeds) as Shape['breed'][]).map((breed, index) => {
              return <button key={breed} aria-pressed={shape.breed === breed} className="sculpt-choice grid w-24 justify-items-center gap-1 py-2"
                onClick={() => onChange({ body: shape.body, breed, values: {}, blueVersion: 1 })}>
                <img alt="" className="size-16" src={import.meta.env.BASE_URL + 'cat-templates/' + (index + bodies.length) + '.png'} />
                {breed}
              </button>
            })}
          </div>
        </>
      ) : (
        <>
          <div className="mb-1 grid grid-cols-7 gap-0.5">
            {(Object.keys(sections) as Section[]).map(key => <button key={key} className="sculpt-choice text-xs"
              aria-pressed={section === key} onClick={() => onSection(key)}>{key}</button>)}
          </div>
          {section === '毛发' && !grooming && (
            <div className="my-2 flex gap-2" role="group" aria-label="毛长预设">
              {[18, 85].map((length, i) => <button key={length} type="button" className="sculpt-choice min-h-10 flex-1"
                aria-pressed={valueOf(shape, '毛发长度') === length}
                onClick={() => onChange({ ...shape, values: { ...shape.values, 毛发长度: length } })}>{i ? '长毛猫' : '短毛猫'}</button>)}
            </div>
          )}
          {!grooming && sections[section].map(key => (
            <label key={key} className="flex min-h-11 items-center gap-2">
              <span className="w-20 shrink-0 text-xs">{key}</span>
              <input type="range" onDoubleClick={() => {
                const values = { ...shape.values }
                delete values[key]
                onChange({ ...shape, values })
              }} min="0" max="100" aria-label={key} value={valueOf(shape, key)}
                className="min-w-0 flex-1 touch-none accent-[#996035]"
                onPointerDown={onSlideStart} onKeyDown={onSlideStart}
                onChange={event => onChange({ ...shape, values: { ...shape.values, [key]: Number(event.target.value) } }, true)}
              />
              <span className="w-7 text-right text-xs tabular-nums">{valueOf(shape, key)}</span>
            </label>
          ))}
          {children}
        </>
      )}
    </fieldset>
  )
}
