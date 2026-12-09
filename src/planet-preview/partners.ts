export type PartnerBindings = { petId?: string; deviceId?: string }

const storageKey = (accountId: string) => 'silifield:planet-partners:' + encodeURIComponent(accountId)

export function readPartnerBindings(accountId: string): PartnerBindings {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(accountId)) ?? 'null') as PartnerBindings | null
    return {
      petId: typeof saved?.petId === 'string' ? saved.petId : undefined,
      deviceId: typeof saved?.deviceId === 'string' ? saved.deviceId : undefined,
    }
  } catch {
    return {}
  }
}

export function savePartnerBindings(accountId: string, bindings: PartnerBindings) {
  localStorage.setItem(storageKey(accountId), JSON.stringify(bindings))
}
