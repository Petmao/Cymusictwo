import { ensureCloudClient } from './client'

/**
 * 短剧数据层（红果短剧接口，经自建 drama-relay 中转）。
 *
 * 接口地址解析顺序：
 *   1. 后台 app_config 表 id = 'drama_api' 的 cfg（{ url: "https://drama.xxx.com" } 或纯字符串）
 *   2. 构建期环境变量 EXPO_PUBLIC_DRAMA_API
 * 两者都没有时页面提示「未配置短剧服务」，其它功能不受影响。
 *
 * 中转服务返回的字段（见 drama-relay/docs/REVERSED_API.md）：
 *   feed    { board, page, items: DramaItem[], hasMore, snapshot }
 *   search  { query, page, items: DramaItem[], hasMore, cursor }
 *   detail  { ...DramaItem, episodes: DramaEpisode[], freeHint, source }
 *   play    { url, quality, source, expiresAt } 或 403 { error: 'locked', message }
 */

export type DramaBoardId = 'hot' | 'new' | 'comic' | 'recommend'

export type DramaBoard = { id: DramaBoardId; title: string }

export type DramaItem = {
	id: string
	title: string
	cover: string
	intro: string
	tags: string[]
	episodeText: string
	episodeCount: number | null
	rating: number | null
	playCount?: string | null
	finished?: boolean
}

export type DramaEpisode = {
	index: number
	videoId: string
	title: string
	duration: number | null
	thumb: string
	free?: boolean
}

export type DramaFeedPage = {
	board: DramaBoardId
	page: number
	items: DramaItem[]
	hasMore: boolean
	snapshot: string
}

export type DramaSearchPage = {
	query: string
	page: number
	items: DramaItem[]
	hasMore: boolean
	cursor: string
}

export type DramaDetail = DramaItem & {
	episodes: DramaEpisode[]
	freeHint: number
	source: string
}

export type DramaPlay = {
	url: string
	quality: string
	source: string
	expiresAt: number
}

export type DramaErrorCode =
	| 'unconfigured'
	| 'network'
	| 'timeout'
	| 'bad_response'
	| 'locked'
	| 'not_found'
	| string

export class DramaError extends Error {
	code: DramaErrorCode
	status: number

	constructor(code: DramaErrorCode, message: string, status = 0) {
		super(message || code)
		this.name = 'DramaError'
		this.code = code
		this.status = status
	}

	get locked() {
		return this.code === 'locked'
	}
}

export const DRAMA_BOARDS: DramaBoard[] = [
	{ id: 'hot', title: '热播' },
	{ id: 'new', title: '新剧' },
	{ id: 'comic', title: '漫剧' },
	{ id: 'recommend', title: '推荐' },
]

// ---------------------------------------------------------------- 服务地址

const BASE_TTL = 60 * 1000
let baseCache: { at: number; base: string; configured: boolean } | null = null

const normalizeBase = (raw: string) => {
	const s = String(raw || '').trim()
	if (!/^https?:\/\//i.test(s)) return ''
	return s.replace(/\/+$/, '')
}

export const resolveDramaBase = async (force = false): Promise<string> => {
	if (!force && baseCache && Date.now() - baseCache.at < BASE_TTL) return baseCache.base

	let base = normalizeBase(process.env.EXPO_PUBLIC_DRAMA_API || '')

	try {
		const client = ensureCloudClient()
		if (client) {
			const { data, error } = await client
				.from('app_config')
				.select('cfg')
				.eq('id', 'drama_api')
				.limit(1)
			if (!error) {
				const cfg: any = (data?.[0] as any)?.cfg
				const url =
					typeof cfg === 'string'
						? cfg
						: cfg && typeof cfg === 'object'
							? cfg.url ?? cfg.base ?? cfg.endpoint ?? cfg.api ?? ''
							: ''
				const normalized = normalizeBase(url)
				if (normalized) base = normalized
			}
		}
	} catch {
		// 云端配置读不到就继续用构建期地址
	}

	baseCache = { at: Date.now(), base, configured: !!base }
	return base
}

export const clearDramaBaseCache = () => {
	baseCache = null
}

// ---------------------------------------------------------------- 请求

const DEFAULT_TIMEOUT = 15000

const request = async <T>(
	path: string,
	params: Record<string, string | number | undefined | null> = {},
	timeoutMs = DEFAULT_TIMEOUT,
): Promise<T> => {
	const base = await resolveDramaBase()
	if (!base) {
		throw new DramaError('unconfigured', '未配置短剧服务，请在后台 app_config 写入 drama_api')
	}

	const qs = Object.keys(params)
		.filter((key) => params[key] !== undefined && params[key] !== null && params[key] !== '')
		.map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(String(params[key]))}`)
		.join('&')
	const url = `${base}${path}${qs ? `?${qs}` : ''}`

	const controller = new AbortController()
	const timer = setTimeout(() => controller.abort(), timeoutMs)
	let response: Response
	try {
		response = await fetch(url, {
			method: 'GET',
			headers: { Accept: 'application/json' },
			signal: controller.signal,
		})
	} catch (error: any) {
		if (error?.name === 'AbortError') {
			throw new DramaError('timeout', '请求超时，请检查网络后重试')
		}
		throw new DramaError('network', '连不上短剧服务，请检查网络或服务地址')
	} finally {
		clearTimeout(timer)
	}

	let payload: any = null
	try {
		payload = await response.json()
	} catch {
		payload = null
	}

	if (!response.ok) {
		const code = payload?.error || `http_${response.status}`
		const message = payload?.message || `短剧服务返回 ${response.status}`
		throw new DramaError(code, message, response.status)
	}
	if (!payload || typeof payload !== 'object') {
		throw new DramaError('bad_response', '短剧服务返回了无法解析的数据', response.status)
	}
	return payload as T
}

// ---------------------------------------------------------------- 业务接口

export const fetchDramaFeed = (
	board: DramaBoardId,
	page = 1,
	snapshot = '',
): Promise<DramaFeedPage> =>
	request<DramaFeedPage>('/api/drama/feed', {
		board,
		page,
		snapshot: board === 'recommend' ? snapshot : undefined,
	})

export const searchDrama = (query: string, page = 1, cursor = ''): Promise<DramaSearchPage> =>
	request<DramaSearchPage>('/api/drama/search', { q: query.trim(), page, cursor }, 25000)

// 详情缓存 30 分钟：从详情页进播放器时不用再拉一次选集
const DETAIL_TTL = 30 * 60 * 1000
const detailCache = new Map<string, { at: number; data: DramaDetail }>()

export const fetchDramaDetail = async (seriesId: string, force = false): Promise<DramaDetail> => {
	if (!force) {
		const hit = detailCache.get(seriesId)
		if (hit && Date.now() - hit.at < DETAIL_TTL) return hit.data
	}
	const data = await request<DramaDetail>('/api/drama/detail', { series_id: seriesId }, 25000)
	detailCache.set(seriesId, { at: Date.now(), data })
	return data
}

export const fetchDramaPlay = (params: {
	seriesId?: string
	episode?: number
	videoId?: string
}): Promise<DramaPlay> =>
	request<DramaPlay>('/api/drama/play', {
		series_id: params.seriesId,
		episode: params.episode,
		video_id: params.videoId,
	}, 20000)

export const fetchDramaBoards = async (): Promise<DramaBoard[]> => {
	try {
		const data = await request<{ boards: DramaBoard[] }>('/api/drama/boards', {}, 8000)
		return Array.isArray(data.boards) && data.boards.length ? data.boards : DRAMA_BOARDS
	} catch {
		return DRAMA_BOARDS
	}
}
