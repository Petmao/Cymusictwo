import {
	DRAMA_BOARDS,
	DramaBoard,
	DramaBoardId,
	DramaError,
	DramaItem,
	fetchDramaBoards,
	fetchDramaFeed,
} from '@/cloud/drama'
import { GradientScreen } from '@/components/GradientScreen'
import { radius, spacing, strokeWidth } from '@/constants/tokens'
import { useAppTheme } from '@/hooks/useAppTheme'
import { Ionicons } from '@expo/vector-icons'
import { router } from 'expo-router'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
	ActivityIndicator,
	FlatList,
	Image,
	Pressable,
	RefreshControl,
	StyleSheet,
	Text,
	useWindowDimensions,
	View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

/**
 * 短剧 tab：红果短剧的榜单 / 推荐流。
 *
 * 数据来自 drama-relay（/api/drama/feed），接口地址在后台 app_config 的 drama_api 里配。
 * 点卡片进详情页，选集后进竖屏播放器。
 */

type ListState = {
	items: DramaItem[]
	page: number
	hasMore: boolean
	snapshot: string
}

const EMPTY_STATE: ListState = { items: [], page: 0, hasMore: true, snapshot: '' }

const DramaScreen = () => {
	const insets = useSafeAreaInsets()
	const { width } = useWindowDimensions()
	const { colors, gradients, isDark } = useAppTheme()

	const [boards, setBoards] = useState<DramaBoard[]>(DRAMA_BOARDS)
	const [board, setBoard] = useState<DramaBoardId>('hot')
	const [state, setState] = useState<ListState>(EMPTY_STATE)
	const [loading, setLoading] = useState(false)
	const [refreshing, setRefreshing] = useState(false)
	const [error, setError] = useState<DramaError | null>(null)

	// 防竞态：切换 board / 刷新时旧请求的结果直接丢掉
	const requestSeq = useRef(0)
	const stateRef = useRef<ListState>(EMPTY_STATE)
	stateRef.current = state

	const cardWidth = useMemo(() => {
		const horizontal = spacing.lg * 2
		const gap = spacing.sm
		return Math.floor((width - horizontal - gap * 2) / 3)
	}, [width])

	useEffect(() => {
		fetchDramaBoards()
			.then((list) => {
				if (list.length) setBoards(list)
			})
			.catch(() => undefined)
	}, [])

	const loadFirst = useCallback(
		async (targetBoard: DramaBoardId, isRefresh: boolean) => {
			const seq = ++requestSeq.current
			if (isRefresh) setRefreshing(true)
			else setLoading(true)
			setError(null)
			try {
				const resp = await fetchDramaFeed(targetBoard, 1)
				if (seq !== requestSeq.current) return
				setState({
					items: resp.items,
					page: 1,
					hasMore: resp.hasMore,
					snapshot: resp.snapshot || '',
				})
			} catch (err: any) {
				if (seq !== requestSeq.current) return
				setError(
					err instanceof DramaError
						? err
						: new DramaError('network', err?.message || '加载失败'),
				)
				if (!isRefresh) setState(EMPTY_STATE)
			} finally {
				if (seq === requestSeq.current) {
					setLoading(false)
					setRefreshing(false)
				}
			}
		},
		[],
	)

	useEffect(() => {
		loadFirst(board, false)
	}, [board, loadFirst])

	const loadMore = useCallback(async () => {
		const cur = stateRef.current
		if (loading || refreshing || !cur.hasMore || cur.items.length === 0) return
		const seq = requestSeq.current
		setLoading(true)
		try {
			const nextPage = cur.page + 1
			const resp = await fetchDramaFeed(board, nextPage, cur.snapshot)
			if (seq !== requestSeq.current) return
			setState((prev) => {
				const seen = new Set(prev.items.map((it) => it.id))
				const merged = [...prev.items]
				resp.items.forEach((it) => {
					if (!seen.has(it.id)) {
						seen.add(it.id)
						merged.push(it)
					}
				})
				return {
					items: merged,
					page: nextPage,
					hasMore: resp.hasMore && resp.items.length > 0,
					snapshot: prev.snapshot || resp.snapshot || '',
				}
			})
		} catch {
			// 翻页失败保留已有内容，下次滑到底再试
		} finally {
			setLoading(false)
		}
	}, [board, loading, refreshing])

	const openDetail = useCallback((item: DramaItem) => {
		router.push({
			pathname: '/(modals)/dramaDetail',
			params: { seriesId: item.id, title: item.title },
		})
	}, [])

	const renderCard = useCallback(
		({ item }: { item: DramaItem }) => (
			<Pressable
				style={({ pressed }) => [
					styles.card,
					{ width: cardWidth, opacity: pressed ? 0.82 : 1 },
				]}
				onPress={() => openDetail(item)}
			>
				<View
					style={[
						styles.posterWrap,
						{ width: cardWidth, height: Math.round(cardWidth * 1.38) },
					]}
				>
					{item.cover ? (
						<Image
							source={{ uri: item.cover }}
							style={[styles.poster, { backgroundColor: colors.surfaceMuted }]}
							resizeMode="cover"
						/>
					) : (
						<View style={[styles.poster, styles.posterEmpty, { backgroundColor: colors.surfaceMuted }]}>
							<Ionicons name="film-outline" size={26} color={colors.textMuted} />
						</View>
					)}
					{item.episodeText ? (
						<View style={styles.badge}>
							<Text style={styles.badgeText} numberOfLines={1}>
								{item.episodeText}
							</Text>
						</View>
					) : null}
				</View>
				<Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>
					{item.title}
				</Text>
				{item.tags && item.tags.length > 0 ? (
					<Text style={[styles.tagLine, { color: colors.textMuted }]} numberOfLines={1}>
						{item.tags.slice(0, 2).join(' · ')}
					</Text>
				) : item.intro ? (
					<Text style={[styles.tagLine, { color: colors.textMuted }]} numberOfLines={1}>
						{item.intro}
					</Text>
				) : null}
			</Pressable>
		),
		[cardWidth, colors.surfaceMuted, colors.text, colors.textMuted, openDetail],
	)

	const listHeader = useMemo(
		() => (
			<View style={styles.header}>
				<View style={styles.titleRow}>
					<Text style={[styles.pageTitle, { color: colors.text }]}>短剧</Text>
					<Text style={[styles.pageSub, { color: colors.textMuted }]}>红果热播 · 竖屏连刷</Text>
				</View>

				<Pressable
					onPress={() => router.push('/(modals)/dramaSearch' as never)}
					style={[
						styles.searchBar,
						{
							backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.72)',
							borderColor: colors.border,
						},
					]}
				>
					<Ionicons name="search" size={17} color={colors.textMuted} />
					<Text style={[styles.searchPlaceholder, { color: colors.placeholder }]}>
						搜剧名、演员、题材
					</Text>
				</Pressable>

				<View style={styles.boardRow}>
					{boards.map((b) => {
						const active = b.id === board
						return (
							<Pressable
								key={b.id}
								onPress={() => {
									if (b.id !== board) setBoard(b.id)
								}}
								style={[
									styles.boardChip,
									{
										backgroundColor: active
											? gradients.rose[0]
											: isDark
												? 'rgba(255,255,255,0.08)'
												: 'rgba(255,255,255,0.66)',
										borderColor: active ? 'transparent' : colors.border,
									},
								]}
							>
								<Text
									style={[
										styles.boardText,
										{ color: active ? '#FFFFFF' : colors.textMuted },
									]}
								>
									{b.title}
								</Text>
							</Pressable>
						)
					})}
				</View>
			</View>
		),
		[board, boards, colors.border, colors.placeholder, colors.text, colors.textMuted, gradients.rose, isDark],
	)

	const listEmpty = useMemo(() => {
		if (loading && state.items.length === 0) {
			return (
				<View style={styles.emptyBox}>
					<ActivityIndicator color={colors.primary} />
					<Text style={[styles.emptyText, { color: colors.textMuted, marginTop: spacing.sm }]}>
						正在拉取短剧…
					</Text>
				</View>
			)
		}
		if (error) {
			const unconfigured = error.code === 'unconfigured'
			return (
				<View style={styles.emptyBox}>
					<View style={[styles.emptyIcon, { backgroundColor: gradients.glow }]}>
						<Ionicons
							name={unconfigured ? 'link-outline' : 'cloud-offline-outline'}
							size={34}
							color={colors.primary}
						/>
					</View>
					<Text style={[styles.emptyTitle, { color: colors.text }]}>
						{unconfigured ? '还未接入短剧服务' : '短剧加载失败'}
					</Text>
					<Text style={[styles.emptyText, { color: colors.textMuted }]}>
						{unconfigured
							? '在后台 app_config 表写入 id=drama_api，cfg 填中转服务地址（如 {"url":"https://drama.example.com"}）'
							: error.message}
					</Text>
					{!unconfigured ? (
						<Pressable
							style={[styles.retryBtn, { backgroundColor: gradients.rose[0] }]}
							onPress={() => loadFirst(board, false)}
						>
							<Text style={styles.retryText}>重新加载</Text>
						</Pressable>
					) : null}
				</View>
			)
		}
		return (
			<View style={styles.emptyBox}>
				<Text style={[styles.emptyText, { color: colors.textMuted }]}>这个榜单暂时没有内容</Text>
			</View>
		)
	}, [
		board,
		colors.primary,
		colors.text,
		colors.textMuted,
		error,
		gradients.glow,
		gradients.rose,
		loadFirst,
		loading,
		state.items.length,
	])

	return (
		<GradientScreen>
			<View style={[styles.root, { paddingTop: insets.top + spacing.sm }]}>
				<FlatList
					data={state.items}
					keyExtractor={(item) => item.id}
					renderItem={renderCard}
					numColumns={3}
					ListHeaderComponent={listHeader}
					ListEmptyComponent={listEmpty}
					ListFooterComponent={
						state.items.length > 0 && loading && !refreshing ? (
							<View style={styles.footer}>
								<ActivityIndicator color={colors.textMuted} />
							</View>
						) : state.items.length > 0 && !state.hasMore ? (
							<View style={styles.footer}>
								<Text style={[styles.footerText, { color: colors.textMuted }]}>
									已经到底啦
								</Text>
							</View>
						) : (
							<View style={{ height: 16 }} />
						)
					}
					columnWrapperStyle={styles.columns}
					contentContainerStyle={[styles.content, { paddingBottom: 150 }]}
					showsVerticalScrollIndicator={false}
					onEndReached={loadMore}
					onEndReachedThreshold={0.4}
					refreshControl={
						<RefreshControl
							refreshing={refreshing}
							onRefresh={() => loadFirst(board, true)}
							tintColor={colors.primary}
						/>
					}
				/>
			</View>
		</GradientScreen>
	)
}

export default DramaScreen

const styles = StyleSheet.create({
	root: {
		flex: 1,
	},
	content: {
		paddingHorizontal: spacing.lg,
	},
	columns: {
		gap: spacing.sm,
		marginBottom: spacing.md,
	},
	header: {
		paddingBottom: spacing.md,
	},
	titleRow: {
		flexDirection: 'row',
		alignItems: 'flex-end',
		marginBottom: spacing.md,
	},
	pageTitle: {
		fontSize: 28,
		fontWeight: '800',
		letterSpacing: -0.6,
	},
	pageSub: {
		fontSize: 12,
		marginLeft: spacing.sm,
		marginBottom: 4,
	},
	searchBar: {
		flexDirection: 'row',
		alignItems: 'center',
		height: 44,
		paddingHorizontal: spacing.md,
		borderRadius: radius.pill,
		borderWidth: strokeWidth,
		marginBottom: spacing.md,
	},
	searchPlaceholder: {
		fontSize: 14,
		marginLeft: spacing.sm,
	},
	boardRow: {
		flexDirection: 'row',
		gap: spacing.sm,
	},
	boardChip: {
		paddingHorizontal: spacing.lg,
		height: 34,
		borderRadius: radius.pill,
		borderWidth: strokeWidth,
		alignItems: 'center',
		justifyContent: 'center',
	},
	boardText: {
		fontSize: 13,
		fontWeight: '700',
		letterSpacing: 0.1,
	},
	card: {
		alignItems: 'flex-start',
	},
	posterWrap: {
		borderRadius: radius.md,
		overflow: 'hidden',
	},
	poster: {
		width: '100%',
		height: '100%',
	},
	posterEmpty: {
		alignItems: 'center',
		justifyContent: 'center',
	},
	badge: {
		position: 'absolute',
		left: 6,
		bottom: 6,
		paddingHorizontal: 6,
		paddingVertical: 2,
		borderRadius: radius.xs,
		backgroundColor: 'rgba(0,0,0,0.55)',
	},
	badgeText: {
		fontSize: 9.5,
		fontWeight: '700',
		color: 'rgba(255,255,255,0.92)',
	},
	title: {
		fontSize: 13,
		fontWeight: '600',
		lineHeight: 18,
		marginTop: 6,
	},
	tagLine: {
		fontSize: 10.5,
		marginTop: 2,
	},
	emptyBox: {
		alignItems: 'center',
		paddingTop: 64,
		paddingHorizontal: spacing.lg,
	},
	emptyIcon: {
		width: 84,
		height: 84,
		borderRadius: 42,
		alignItems: 'center',
		justifyContent: 'center',
		marginBottom: spacing.md,
	},
	emptyTitle: {
		fontSize: 16,
		fontWeight: '700',
		marginBottom: spacing.sm,
	},
	emptyText: {
		fontSize: 12.5,
		lineHeight: 19,
		textAlign: 'center',
	},
	retryBtn: {
		marginTop: spacing.lg,
		paddingHorizontal: 24,
		paddingVertical: 10,
		borderRadius: radius.pill,
	},
	retryText: {
		fontSize: 13,
		fontWeight: '700',
		color: '#FFFFFF',
	},
	footer: {
		paddingVertical: spacing.lg,
		alignItems: 'center',
	},
	footerText: {
		fontSize: 11.5,
	},
})
