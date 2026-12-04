export type Turn = { seconds: number; tools: number; cache?: number }

declare module 'claude-code' {
  interface PluginState {
    'status-band': {
      last: Turn | null
      isHidden: boolean
      baseline: Record<string, number>
      frame: number
    }
  }
}
