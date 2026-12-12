/** Remove the media left by the retired pet capture flow. */
let opening: Promise<IDBDatabase> | undefined
function database(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('silifield-media', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('records')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => { opening = undefined; reject(request.error) }
    request.onblocked = () => { opening = undefined; reject(new Error('本地存储暂不可用，请关闭其他页面后重试')) }
  })
  return opening
}
export async function deletePetCaptureMedia(accountId: string): Promise<void> {
  const prefix = `pet:${accountId}:`
  const db = await database()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('records', 'readwrite')
    const cursor = transaction.objectStore('records').openKeyCursor(IDBKeyRange.bound(prefix, prefix + '\uffff'))
    cursor.onsuccess = () => {
      if (!cursor.result) return
      const key = cursor.result.primaryKey as string
      if (!key.slice(prefix.length).includes(':')) transaction.objectStore('records').delete(key)
      cursor.result.continue()
    }
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })
}
