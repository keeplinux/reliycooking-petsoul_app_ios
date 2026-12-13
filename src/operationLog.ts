import { scopedKey } from './storage'

/** 本机操作记录：每次下发控制指令记一条，按账号隔离 */
export type OperationRecord = {
  id: string
  at: number
  sn: string
  label: string
  source: 'button' | 'voice'
  ok: boolean
}

const operationsKey = 'pet-smart-app:operations-v1'
const LIMIT = 200

function isRecord(value: unknown): value is OperationRecord {
  if (typeof value !== 'object' || value === null) return false
  const item = value as Partial<OperationRecord>
  return (
    typeof item.id === 'string' &&
    typeof item.at === 'number' &&
    typeof item.sn === 'string' &&
    typeof item.label === 'string' &&
    (item.source === 'button' || item.source === 'voice') &&
    typeof item.ok === 'boolean'
  )
}

/** 读取操作记录，最新在前；数据缺失或损坏时回退空列表 */
export function readOperations(accountId?: string): OperationRecord[] {
  try {
    const raw = window.localStorage.getItem(scopedKey(operationsKey, accountId))
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.filter(isRecord).slice(0, LIMIT) : []
  } catch {
    return []
  }
}

/** 整体替换某个账号下的操作记录，只用于模拟设备的演示数据；最新在前 */
export function replaceOperations(records: Omit<OperationRecord, 'id'>[], accountId?: string): OperationRecord[] {
  const next = records.slice(0, LIMIT).map(record => ({ ...record, id: crypto.randomUUID() }))
  try {
    window.localStorage.setItem(scopedKey(operationsKey, accountId), JSON.stringify(next))
  } catch {
    // 存储已满或被禁用时忽略，不影响控制。
  }
  return next
}

/** 追加一条操作记录并返回新列表；存储不可用时仍返回列表，只是不落盘 */
export function appendOperation(
  record: Omit<OperationRecord, 'id' | 'at'>,
  accountId?: string,
): OperationRecord[] {
  const next = [
    { ...record, id: crypto.randomUUID(), at: Date.now() },
    ...readOperations(accountId),
  ].slice(0, LIMIT)
  try {
    window.localStorage.setItem(scopedKey(operationsKey, accountId), JSON.stringify(next))
  } catch {
    // 存储已满或被禁用时忽略，不影响控制。
  }
  return next
}
