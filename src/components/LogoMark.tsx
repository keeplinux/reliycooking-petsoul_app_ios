export function LogoMark({ size = 'md', tone = 'ink' }: {
  size?: 'sm' | 'md' | 'lg'
  tone?: 'ink' | 'gold'
}) {
  const sizeClass = size === 'lg' ? 'h-[72px]' : size === 'sm' ? 'h-6' : 'h-12'

  return (
    <img
      src={import.meta.env.BASE_URL + 'brand/' + tone + '.png'}
      alt="硅宠场域商标图案"
      className={'w-auto shrink-0 ' + sizeClass}
    />
  )
}
