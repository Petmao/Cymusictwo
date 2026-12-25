import {
	DramaEpisode,
	DramaError,
	DramaPlay,
	fetchDramaDetail,
	fetchDramaPlay,
} from '@/cloud/drama'
import { radius } from '@/constants/tokens'
import { Ionicons } from '@expo/vector-icons'
import { AVPlaybackStatus, ResizeMode, Video } from 'expo-av'
import { router, useLocalSearchParams } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
	ActivityIndicator,
	Pressable,
	StyleSheet,
	Text,
	View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

/**
 * 短剧竖屏播放器。
 *
 * 播放地址来自 drama-relay 的 /api/drama/play：
 *   - 游客态公开集（前 5 集）：官方网页端 fallback 片源，360p 明文 MP4 直链；
 *   - 其它集：中转返回 403 { error: 'locked' }，页面给出提示，可跳下一集或返回。
 * 播完自动下一集；下一集直接拿选集列表里的 videoId 去请求 /play。
 */
const DramaPlayerScreen = () => {
	const insets = useSafeAreaInsets()
	const params = useLocalSearchParams<{
		seriesId?: string
		episode?: string
		videoId?: string
		episodeCount?: string
		dramaTitle?: string
	}>()
	const seriesId = String(params.seriesId || '')
	const initialEpisode = Math.max(1, parseInt(String(params.episode || '1'), 10) || 1)
	const initialVideoId = String(params.videoId || '')

	const [episodes, setEpisodes] = useState<DramaEpisode[]>([])
	const [episodeCount, setEpisodeCount] = useState<number>(
		Math.max(0, parseInt(String(params.episodeCount || '0'), 10) || 0),
	)
	const [dramaTitle, setDramaTitle] = useState<string>(String(params.dramaTitle || ''))
	const [current, setCurrent] = useState<number>(initialEpisode)
	const [play, setPlay] = useState<DramaPlay | null>(null)
	const [loading, setLoading] = useState(true)
	const [error, setError] = useState<DramaError | null>(null)
	const [paused, setPaused] = useState(false)
	const [progress, setProgress] = useState({ pos: 0, dur: 0 })

	const videoRef = useRef<Video | null>(null)
	const currentRef = useRef(current)
	currentRef.current = current
	const episodesRef = useRef(episodes)
	episodesRef.current = episodes

	// 选集列表：详情缓存命中时是同步的，进页面基本立刻有
	useEffect(() => {
		let alive = true
		if (!seriesId) return
		fetchDramaDetail(seriesId)
			.then((d) => {
				if (!alive) return
				if (d.episodes?.length) {
					setEpisodes(d.episodes)
					setEpisodeCount(Math.max(d.episodes.length, d.episodeCount || 0))
				}
				if (d.title) setDramaTitle((prev) => prev || d.title)
			})
			.catch(() => undefined)
		return () => {
			alive = false
		}
	}, [seriesId])

	// 拉取当前集播放地址
	const loadPlay = useCallback(
		async (epIndex: number) => {
			setLoading(true)
			setError(null)
			setPaused(false)
			setProgress({ pos: 0, dur: 0 })
			try {
				const list = episodesRef.current
				const match = list.find((e) => e.index === epIndex)
				// 只在首集、选集列表还没回来时用路由带来的 videoId
				const videoId =
					match?.videoId ||
					(epIndex === initialEpisode && !list.length ? initialVideoId : '')
				if (!seriesId && !videoId) {
					throw new DramaError('bad_request', '缺少剧集参数')
				}
				const info = await fetchDramaPlay({ seriesId, episode: epIndex, videoId })
				if (currentRef.current !== epIndex) return
				setPlay(info)
			} catch (err: any) {
				if (currentRef.current !== epIndex) return
				setPlay(null)
				setError(err instanceof DramaError ? err : new DramaError('network', '播放地址获取失败'))
			} finally {
				if (currentRef.current === epIndex) setLoading(false)
			}
		},
		[initialEpisode, initialVideoId, seriesId],
	)

	useEffect(() => {
		loadPlay(current)
	}, [current, loadPlay])

	const total = episodeCount || episodes.length || initialEpisode

	const goTo = useCallback(
		(target: number) => {
			if (target < 1) return
			if (total > 0 && target > total) return
			// 选集列表还没回来时，靠 seriesId+episode 也能请求（中转按详情里的选集映射）
			setCurrent(target)
		},
		[total],
	)

	const goNext = useCallback(() => {
		goTo(currentRef.current + 1)
	}, [goTo])

	const handleStatus = useCallback(
		(status: AVPlaybackStatus) => {
			if (!status.isLoaded) return
			if (status.durationMillis) {
				setProgress((prev) => {
					const dur = status.durationMillis || 0
					const pos = status.positionMillis || 0
					if (Math.abs(prev.dur - dur) < 300 && Math.abs(prev.pos - pos) < 400) return prev
					return { dur, pos }
				})
			}
			if (status.didJustFinish) {
				const next = currentRef.current + 1
				if (total <= 0 || next <= total) {
					goTo(next)
				}
			}
		},
		[goTo, total],
	)

	const togglePause = useCallback(async () => {
		const video = videoRef.current
		if (!video) return
		try {
			if (paused) {
				await video.playAsync()
				setPaused(false)
			} else {
				await video.pauseAsync()
				setPaused(true)
			}
		} catch {
			// 还没准备好，忽略
		}
	}, [paused])

	const retry = useCallback(() => {
		loadPlay(currentRef.current)
	}, [loadPlay])

	useEffect(
		() => () => {
			videoRef.current?.unloadAsync().catch(() => undefined)
		},
		[],
	)

	const ratio = useMemo(() => {
		if (!progress.dur) return 0
		return Math.max(0, Math.min(1, progress.pos / progress.dur))
	}, [progress])

	const fmt = (ms: number) => {
		const s = Math.max(0, Math.floor(ms / 1000))
		const m = Math.floor(s / 60)
		return `${m}:${String(s % 60).padStart(2, '0')}`
	}

	const isLast = total > 0 && current >= total
	const ep = episodes.find((e) => e.index === current)

	return (
		<View style={styles.root}>
			<StatusBar hidden />

			{play && !error ? (
				<Video
					key={`${current}-${play.url}`}
					ref={videoRef}
					source={{ uri: play.url }}
					style={StyleSheet.absoluteFill}
					resizeMode={ResizeMode.CONTAIN}
					shouldPlay
					isLooping={false}
					isMuted={false}
					progressUpdateIntervalMillis={500}
					onPlaybackStatusUpdate={handleStatus}
					onError={() => {
						setError(new DramaError('playback', '视频播放出错，可能片源已过期'))
					}}
				/>
			) : null}

			{/* 中间状态层 */}
			{loading ? (
				<View style={styles.centerOverlay} pointerEvents="none">
					<ActivityIndicator color="rgba(255,255,255,0.9)" />
					<Text style={styles.centerHint}>正在获取第 {current} 集…</Text>
				</View>
			) : null}

			{!loading && error ? (
				<View style={styles.centerOverlay}>
					<View style={styles.errorIcon}>
						<Ionicons
							name={error.locked ? 'lock-closed' : 'alert-circle-outline'}
							size={34}
							color="rgba(255,255,255,0.9)"
						/>
					</View>
					<Text style={styles.errorTitle}>
						{error.locked ? `第 ${current} 集暂未开放` : '播放失败'}
					</Text>
					<Text style={styles.errorText}>{error.message}</Text>
					<View style={styles.errorActions}>
						{!error.locked ? (
							<Pressable style={styles.errorBtn} onPress={retry}>
								<Text style={styles.errorBtnText}>重试</Text>
							</Pressable>
						) : null}
						{!isLast ? (
							<Pressable style={[styles.errorBtn, styles.errorBtnPrimary]} onPress={goNext}>
								<Text style={styles.errorBtnText}>看下一集</Text>
							</Pressable>
						) : null}
					</View>
				</View>
			) : null}

			{/* 透明层接单击：播放 / 暂停 */}
			{play && !error && !loading ? (
				<Pressable style={StyleSheet.absoluteFill} onPress={togglePause} />
			) : null}

			{/* 顶栏 */}
			<View style={[styles.topBar, { top: insets.top + 6 }]} pointerEvents="box-none">
				<Pressable style={styles.roundBtn} onPress={() => router.back()} hitSlop={8}>
					<Ionicons name="chevron-down" size={22} color="rgba(255,255,255,0.94)" />
				</Pressable>
				<View style={styles.topCenter} pointerEvents="none">
					<Text style={styles.topTitle} numberOfLines={1}>
						{dramaTitle || '短剧'}
					</Text>
					<Text style={styles.topSub}>
						第 {current} 集{total > 0 ? ` / 共 ${total} 集` : ''}
					</Text>
				</View>
				<View style={{ width: 38 }} />
			</View>

			{/* 底栏：进度 + 播放/暂停 + 下一集 */}
			<View style={[styles.bottomBar, { paddingBottom: insets.bottom + 14 }]}>
				<View style={styles.progressRow}>
					<Text style={styles.timeText}>{fmt(progress.pos)}</Text>
					<View style={styles.progressTrack}>
						<View style={[styles.progressFill, { width: `${Math.round(ratio * 100)}%` }]} />
					</View>
					<Text style={styles.timeText}>{fmt(progress.dur)}</Text>
				</View>
				<View style={styles.controlRow}>
					<View style={{ width: 44 }} />
					<Pressable style={styles.playBtn} onPress={togglePause} hitSlop={8}>
						<Ionicons
							name={paused ? 'play' : 'pause'}
							size={26}
							color="#FFFFFF"
						/>
					</Pressable>
					<Pressable
						style={[styles.nextBtn, isLast ? { opacity: 0.35 } : null]}
						onPress={() => {
							if (!isLast) goNext()
						}}
						hitSlop={8}
					>
						<Ionicons name="play-skip-forward" size={22} color="#FFFFFF" />
					</Pressable>
				</View>
				{ep?.free === false ? (
					<Text style={styles.lockHint}>
						该集未开放官网片源，需在红果 App 内观看；可返回换一部剧
					</Text>
				) : null}
			</View>
		</View>
	)
}

export default DramaPlayerScreen

const styles = StyleSheet.create({
	root: {
		flex: 1,
		backgroundColor: '#000000',
	},
	centerOverlay: {
		...StyleSheet.absoluteFillObject,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 36,
		backgroundColor: 'rgba(0,0,0,0.55)',
	},
	centerHint: {
		marginTop: 12,
		fontSize: 12,
		color: 'rgba(255,255,255,0.72)',
	},
	errorIcon: {
		width: 70,
		height: 70,
		borderRadius: 35,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: 'rgba(255,255,255,0.12)',
		marginBottom: 14,
	},
	errorTitle: {
		fontSize: 16,
		fontWeight: '700',
		color: '#FFFFFF',
		marginBottom: 8,
	},
	errorText: {
		fontSize: 12.5,
		lineHeight: 19,
		color: 'rgba(255,255,255,0.7)',
		textAlign: 'center',
	},
	errorActions: {
		flexDirection: 'row',
		marginTop: 18,
	},
	errorBtn: {
		paddingHorizontal: 20,
		paddingVertical: 10,
		borderRadius: radius.pill,
		backgroundColor: 'rgba(255,255,255,0.16)',
		marginHorizontal: 6,
	},
	errorBtnPrimary: {
		backgroundColor: 'rgba(240,104,143,0.9)',
	},
	errorBtnText: {
		fontSize: 13,
		fontWeight: '700',
		color: '#FFFFFF',
	},
	topBar: {
		position: 'absolute',
		left: 14,
		right: 14,
		flexDirection: 'row',
		alignItems: 'center',
	},
	roundBtn: {
		width: 38,
		height: 38,
		borderRadius: 19,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: 'rgba(0,0,0,0.35)',
	},
	topCenter: {
		flex: 1,
		alignItems: 'center',
		marginHorizontal: 8,
	},
	topTitle: {
		fontSize: 14,
		fontWeight: '700',
		color: 'rgba(255,255,255,0.95)',
	},
	topSub: {
		fontSize: 11,
		color: 'rgba(255,255,255,0.65)',
		marginTop: 2,
	},
	bottomBar: {
		position: 'absolute',
		left: 0,
		right: 0,
		bottom: 0,
		paddingHorizontal: 18,
		paddingTop: 10,
		backgroundColor: 'rgba(0,0,0,0.28)',
	},
	progressRow: {
		flexDirection: 'row',
		alignItems: 'center',
	},
	timeText: {
		fontSize: 10.5,
		color: 'rgba(255,255,255,0.7)',
		width: 34,
		textAlign: 'center',
	},
	progressTrack: {
		flex: 1,
		height: 3,
		borderRadius: 2,
		backgroundColor: 'rgba(255,255,255,0.22)',
		overflow: 'hidden',
		marginHorizontal: 6,
	},
	progressFill: {
		height: '100%',
		borderRadius: 2,
		backgroundColor: '#F0688F',
	},
	controlRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginTop: 8,
	},
	playBtn: {
		width: 52,
		height: 52,
		borderRadius: 26,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: 'rgba(255,255,255,0.16)',
	},
	nextBtn: {
		width: 44,
		height: 44,
		borderRadius: 22,
		alignItems: 'center',
		justifyContent: 'center',
	},
	lockHint: {
		fontSize: 10.5,
		color: 'rgba(255,255,255,0.55)',
		textAlign: 'center',
		marginTop: 6,
	},
})
