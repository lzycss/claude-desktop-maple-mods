// 小枫叶工作台的状态契约：面板绘制所依据的 $.state 键都在这里声明。
export type MapleDeskDelivery = {
  path: string
  at: number
  src: 'write' | 'edit' | 'send' | 'mention' | 'bash'
  /** 产生这条交付的会话；第一版留下的旧记录没有它，一律算历史。 */
  sid?: string
}

export type MapleDeskInfo = {
  status: 'idle' | 'loading' | 'ready' | 'error'
  notes: number
  links: number
  broken: number
  tags: number
  skipped: number
  at: number
  error: string
}

export type MapleDeskTab = 'delivery' | 'kb' | 'tidy'

declare module 'claude-code' {
  interface PluginState {
    'maple-desk': {
      tab: MapleDeskTab
      kind: 'all' | 'doc' | 'image' | 'video' | 'md' | 'code' | 'other'
      kbView: 'tree' | 'recent' | 'tags'
      query: string
      dir: string
      openDirs: string[]
      openTags: string[]
      stack: string[]
      limit: number
      records: Shaped<MapleDeskDelivery[]>
      found: Shaped<MapleDeskDelivery[]>
      tick: number
      historyOpen: boolean
      layout: 'grid' | 'list'
      thumbs: Shaped<string[]>
      missing: Shaped<string[]>
      info: Shaped<MapleDeskInfo>
      preview: string
      synced: number
      confirm: string
      hq: string
      trashed: Shaped<string[]>
    }
  }
}
