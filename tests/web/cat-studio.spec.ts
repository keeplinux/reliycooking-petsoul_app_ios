import { expect, test } from '@playwright/test'
import { coatPalette } from '../../src/cat-studio/palette'

test('猫咪工作室可转动、缩放、在表面上色和撤销', async ({ page }) => {
  expect(new Set(coatPalette.flat()).size).toBe(256)
  await page.goto('/?preview=cat-studio')
  const stage = page.getByTestId('cat-studio-stage')
  await expect(stage).toHaveAttribute('data-state', 'ready')
  const canvas = stage.locator('canvas')
  const box = (await canvas.boundingBox())!
  const tools = page.getByRole('group', { name: '模型工具' })
  await expect(stage).toHaveCSS('border-top-width', '0px')
  expect(box.width).toBe(page.viewportSize()!.width)
  expect((await tools.boundingBox())!.y).toBeLessThan(box.y + box.height)
  const at = (x: number, y: number) => [box.x + box.width * x, box.y + box.height * y] as const
  const modelFrame = () => canvas.screenshot({ style: '.cat-studio-tools { visibility: hidden }' })
  const before = await modelFrame()
  await page.mouse.move(...at(.5, .47))
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(...at(.76, .61), { steps: 6 })
  await page.mouse.up({ button: 'right' })
  const turned = await modelFrame()
  expect(turned.equals(before)).toBe(false)
  await page.getByRole('button', { name: '放大模型' }).click()
  expect((await modelFrame()).equals(turned)).toBe(false)
  await page.getByRole('button', { name: '复位视角' }).click()

  await page.getByRole('button', { name: '画笔', exact: true }).click()
  const wheel = page.getByRole('slider', { name: '旋转色盘' })
  const swatch = page.getByTestId('selected-coat-color')
  const initialColor = await swatch.textContent()
  const ring = (await wheel.boundingBox())!
  await page.mouse.move(ring.x + ring.width / 2, ring.y + ring.height * .08)
  await page.mouse.down()
  await page.mouse.move(ring.x + ring.width * .9, ring.y + ring.height / 2, { steps: 8 })
  await page.mouse.up()
  await expect(swatch).not.toHaveText(initialColor!)
  const hueColor = await swatch.textContent()
  await page.getByRole('slider', { name: '色调深浅' }).press('ArrowRight')
  await expect(swatch).not.toHaveText(hueColor!)
  const width = page.getByRole('slider', { name: '画笔粗细' })
  await width.press('Home')
  await expect(width).toHaveValue('1')
  const sizePreview = page.getByTestId('cat-studio-size-preview')
  await expect(sizePreview).toBeVisible()
  const smallBrush = (await sizePreview.boundingBox())!.width
  await expect(sizePreview).toBeHidden()
  const baseCoat = await modelFrame()
  const undo = page.getByRole('button', { name: '撤销上一笔' })
  await page.touchscreen.tap(...at(.55, .55))
  await expect(undo).toBeEnabled()
  const thin = await modelFrame()
  await undo.click()
  await width.press('End')
  await expect(width).toHaveValue('100')
  expect((await sizePreview.boundingBox())!.width).toBeGreaterThan(smallBrush)
  await page.touchscreen.tap(...at(.55, .55))
  await expect(undo).toBeEnabled()
  await expect(sizePreview).toBeHidden()
  const painted = await modelFrame()
  expect(painted.equals(baseCoat)).toBe(false)
  expect(painted.equals(thin)).toBe(false)

  await page.getByRole('button', { name: '橡皮擦' }).click()
  const eraser = page.getByRole('slider', { name: '橡皮擦大小' })
  await eraser.press('End')
  await expect(eraser).toHaveValue('100')
  expect((await sizePreview.boundingBox())!.width).toBeGreaterThan(smallBrush)
  await expect(sizePreview).toBeHidden()
  await page.touchscreen.tap(...at(.55, .55))
  await expect.poll(async () => (await modelFrame()).equals(painted)).toBe(false)
  await undo.click()
  await expect.poll(async () => (await modelFrame()).equals(painted)).toBe(true)

  await page.mouse.move(...at(.5, .47))
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(...at(.78, .53), { steps: 6 })
  await page.mouse.up({ button: 'right' })
  expect((await modelFrame()).equals(painted)).toBe(false)
  await page.getByRole('button', { name: '复位视角' }).click()
  await page.getByRole('button', { name: '画笔', exact: true }).click()
  await expect.poll(async () => (await modelFrame()).equals(painted)).toBe(true)
  await undo.click()
  await expect(undo).toBeDisabled()
  await expect.poll(async () => (await modelFrame()).equals(baseCoat)).toBe(true)
})

test('双指转动不留笔迹，双击回正也不留笔迹', async ({ page }) => {
  await page.goto('/?preview=cat-studio')
  const stage = page.getByTestId('cat-studio-stage')
  await expect(stage).toHaveAttribute('data-state', 'ready')
  const canvas = stage.locator('canvas')
  const undo = page.getByRole('button', { name: '撤销上一笔' })
  await page.getByRole('button', { name: '复位视角' }).click()
  const front = await canvas.screenshot()
  await canvas.evaluate(element => {
    const capture = element.setPointerCapture
    element.setPointerCapture = () => {}
    const box = element.getBoundingClientRect()
    const send = (type: string, id: number, x: number, y: number) => element.dispatchEvent(new PointerEvent(type, {
      bubbles: true, pointerType: 'touch', pointerId: id, isPrimary: id === 21, button: 0,
      clientX: box.x + x * box.width, clientY: box.y + y * box.height,
    }))
    try {
      send('pointerdown', 21, .46, .42)
      send('pointermove', 21, .49, .42)
      send('pointerdown', 22, .62, .42)
      send('pointermove', 21, .60, .48)
      send('pointermove', 22, .73, .48)
      send('pointerup', 22, .73, .48)
      send('pointermove', 21, .62, .51)
      send('pointerup', 21, .62, .51)
    } finally {
      element.setPointerCapture = capture
    }
  })
  expect((await canvas.screenshot()).equals(front)).toBe(false)
  await expect(undo).toBeDisabled()
  const { x, y, width, height } = (await canvas.boundingBox())!
  await page.touchscreen.tap(x + width * .52, y + height * .48)
  await page.touchscreen.tap(x + width * .52, y + height * .48)
  await expect.poll(async () => (await canvas.screenshot()).equals(front)).toBe(true)
  await expect(undo).toBeDisabled()
})

test('从星球进入毛色工坊，确定后档案和星球恢复同一份笔迹', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await page.getByLabel('手机号', { exact: true }).fill('13800138000')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  const planet = page.getByTestId('planet-preview')
  const metrics = async () => JSON.parse((await page.getByTestId('planet-preview-metrics').textContent()) ?? '{}')
  await expect(planet).toHaveAttribute('data-state', 'ready')
  await expect.poll(async () => (await metrics()).waterStationCatScreen).toHaveLength(2)
  const [catX, catY] = (await metrics()).waterStationCatScreen
  await page.touchscreen.tap(catX, catY)
  await expect(page.getByRole('heading', { name: '毛色工坊' })).toBeVisible()
  await expect(page.locator('input[type=file]')).toHaveCount(0)
  const stage = page.getByTestId('cat-studio-stage')
  await expect(stage).toHaveAttribute('data-state', 'ready')
  await page.getByRole('button', { name: '画笔', exact: true }).click()
  const canvas = stage.locator('canvas')
  const box = (await canvas.boundingBox())!
  await page.touchscreen.tap(box.x + box.width * .55, box.y + box.height * .55)
  await expect(page.getByRole('button', { name: '撤销上一笔' })).toBeEnabled()
  await page.getByPlaceholder('比如：咪咪').fill('栗子云')
  const back = page.getByRole('button', { name: '返回', exact: true })
  const reminder = page.getByRole('dialog', { name: '还有修改未保存' })
  await back.click()
  await expect(reminder).toBeVisible()
  await reminder.getByRole('button', { name: '取消', exact: true }).click()
  await expect(reminder).toBeHidden()
  await expect(page.getByPlaceholder('比如：咪咪')).toHaveValue('栗子云')
  await back.click()
  await reminder.getByRole('button', { name: '确定', exact: true }).click()
  await expect(page.getByRole('heading', { name: '栗子云' })).toBeVisible()
  await expect(page.getByTestId('pet-profile-model')).toHaveAttribute('data-state', 'ready')
  const saved = () => page.evaluate(() => {
    const owner = JSON.parse(localStorage.getItem('pet-smart-app:account')!).id
    const [pet] = JSON.parse(localStorage.getItem('pet-smart-app:pets:' + encodeURIComponent(owner))!)
    return pet
  })
  const record = await saved()
  expect(record.coat.vertices.length).toBeGreaterThan(0)
  expect(record).not.toHaveProperty('media')
  await page.getByRole('button', { name: '编辑猫咪 3D 形象' }).click()
  await expect(stage).toHaveAttribute('data-state', 'ready')
  const nextBox = (await canvas.boundingBox())!
  await page.touchscreen.tap(nextBox.x + nextBox.width * .52, nextBox.y + nextBox.height * .43)
  const undo = page.getByRole('button', { name: '撤销上一笔' })
  await expect(undo).toBeEnabled()
  await undo.click()
  await back.click()
  await expect(reminder).toBeHidden()
  await expect(page.getByRole('heading', { name: '栗子云' })).toBeVisible()
  await page.getByRole('button', { name: '编辑猫咪 3D 形象' }).click()
  await expect(stage).toHaveAttribute('data-state', 'ready')
  await page.touchscreen.tap(nextBox.x + nextBox.width * .52, nextBox.y + nextBox.height * .43)
  await back.click()
  await reminder.getByRole('button', { name: '放弃修改并退出' }).click()
  await expect(page.getByRole('heading', { name: '栗子云' })).toBeVisible()
  expect((await saved()).coat).toEqual(record.coat)
  await page.getByRole('button', { name: '返回', exact: true }).click()
  await expect(planet).toBeVisible()
  await expect.poll(async () => (await metrics()).routineCoatApplied).toBe(true)
  await page.reload()
  await expect(planet).toHaveAttribute('data-state', 'ready')
  await expect.poll(async () => (await metrics()).routineCoatApplied).toBe(true)
  expect((await saved()).coat).toEqual(record.coat)
})

test('旧档案保留基本资料，只清理当前账号的旧录入媒体', async ({ page }) => {
  await page.goto('/')
  const owner = 'workshop-owner'
  const other = 'other-owner'
  await page.evaluate(async ({ owner, other }) => {
    const old = { id: 'pet-old', name: '乌梅', birthday: '2020-12-20', gender: 'female', breed: '待填写', model: { color: '#000000', scale: 1, pattern: 'solid' }, media: { kind: 'photos' } }
    localStorage.setItem('pet-smart-app:account', JSON.stringify({ id: owner, method: 'phone', identifier: '13800138000' }))
    for (const account of [owner, other]) localStorage.setItem('pet-smart-app:pets:' + account, JSON.stringify([old]))
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('silifield-media', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('records')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const tx = request.result.transaction('records', 'readwrite')
        for (const account of [owner, other]) tx.objectStore('records').put({ kind: 'video' }, 'pet:' + account + ':pet-old')
        tx.oncomplete = () => { request.result.close(); resolve() }
        tx.onerror = () => reject(tx.error)
      }
    })
  }, { owner, other })
  await page.reload()
  await expect.poll(() => page.evaluate(async () => new Promise<IDBValidKey[]>((resolve, reject) => {
    const db = indexedDB.open('silifield-media', 1)
    db.onerror = () => reject(db.error)
    db.onsuccess = () => {
      const keys = db.result.transaction('records').objectStore('records').getAllKeys()
      keys.onsuccess = () => { db.result.close(); resolve(keys.result) }
      keys.onerror = () => reject(keys.error)
    }
  }))).toEqual(['pet:' + other + ':pet-old'])
  const records = await page.evaluate(({ owner, other }) => [owner, other].map(account =>
    JSON.parse(localStorage.getItem('pet-smart-app:pets:' + account)!)[0],
  ), { owner, other })
  expect(records[0]).toMatchObject({ id: 'pet-old', name: '乌梅', birthday: '2020-12-20', gender: 'female' })
  expect(records[0]).not.toHaveProperty('media')
  expect(records[1]).toHaveProperty('media')
})
