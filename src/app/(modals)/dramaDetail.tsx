import { DramaDetail, DramaEpisode, DramaError, fetchDramaDetail } from '@/cloud/drama'
import { radius, spacing, strokeWidth } from '@/constants/tokens'
import { useAppTheme } from '@/hooks/useAppTheme'
import { Ionicons } from '@expo/vector-icons'
import { router, useLocalSearchParams } from 'expo-router'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
	ActivityIndicator,
	Image,
	Pressable,
	RefreshControl,
	ScrollView,
	StyleSheet,
	Text,
	useWindowDimensions,
	View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

/**
 * 短剧详情 + 选集。数据来自 /api/drama/detail（App 签名接口，失败时中转会回落官网 SSR）。
 */
const DramaDetailScreen = () => {
	const insets = useSafeAreaInsets()
	const { width } = useWindowDimensions()
	const { colors, gradients, isDark } = useAppTheme()
	const params = useLocalSearchParams<{ seriesId?: string; title?: string }>()
	const seriesId = String(params.seriesId || '')

	const [detail, setDetail] = useState<DramaDetail | null>(null)
	const [loading, setLoading] = useState(true)
	const [refreshing, setRefreshing] = useState(false)
	const [error, setError] = useState<string>('')

	const cellWidth = useMemo(() => {
		const horizontal = spacing.lg * 2 + spacing.md * 2
		const gap = spacing.sm
		return Math.floor((width - horizontal - gap * 4) / 5)
	}, [width])

	const load = useCallback(
		async (force: boolean) => {
			if (!seriesId) {
				setError('缺少剧集 ID')
				setLoading(false)
				return
			}
			if (force) setRefreshing(true)
			else setLoading(true)
			setError('')
			try {
				const data = await fetchDramaDetail(seriesId, force)
				setDetail(data)
			} catch (err: any) {
				setError(err instanceof DramaError ? err.message : '详情加载失败，请稍后重试')
			} finally {
				setLoading(false)
				setRefreshing(false)
			}
		},
		[seriesId],
	)

	useEffect(() => {
		load(false)
	}, [load])

	const openEpisode = useCallback(
		(ep: DramaEpisode) => {
			router.push({
				pathname: '/(modals)/dramaPlayer',
				params: {
					seriesId,
					episode: String(ep.index),
					videoId: ep.videoId,
					episodeCount: String(detail?.episodes?.length || detail?.episodeCount || 0),
					dramaTitle: detail?.title || params.title || '',
				},
			})
		},
		[detail?.episodeCount, detail?.episodes?.length, detail?.title, params.title, seriesId],
	)

	const episodes = detail?.episodes || []
	const freeHint = detail?.freeHint || 5

	return (
		<View style={[styles.root, { backgroundColor: colors.background }]}>
			{/* 顶栏 */}
			<View style={[styles.topBar, { paddingTop: insets.top + spacing.xs }]}>
				<Pressable
					onPress={() => router.back()}
					hitSlop={10}
					style={[
						styles.backBtn,
						{ backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.72)' },
					]}
				>
					<Ionicons name="chevron-back" size={22} color={colors.text} />
				</Pressable>
				<Text style={[styles.topTitle, { color: colors.text }]} numberOfLines={1}>
					{detail?.title || params.title || '短剧详情'}
				</Text>
				<View style={{ width: 38 }} />
			</View>

			{loading && !detail ? (
				<View style={styles.centerBox}>
					<ActivityIndicator color={colors.primary} />
					<Text style={[styles.centerText, { color: colors.textMuted }]}>正在加载剧集…</Text>
				</View>
			) : error && !detail ? (
				<View style={styles.centerBox}>
					<Ionicons name="cloud-offline-outline" size={40} color={colors.textMuted} />
					<Text style={[styles.centerText, { color: colors.textMuted }]}>{error}</Text>
					<Pressable
						style={[styles.retryBtn, { backgroundColor: gradients.rose[0] }]}
						onPress={() => load(false)}
					>
						<Text style={styles.retryText}>重新加载</Text>
					</Pressable>
				</View>
			) : detail ? (
				<ScrollView
					contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
					showsVerticalScrollIndicator={false}
					refreshControl={
						<RefreshControl
							refreshing={refreshing}
							onRefresh={() => load(true)}
							tintColor={colors.primary}
						/>
					}
				>
					{/* 头部：海报 + 简介 */}
					<View style={styles.hero}>
						{detail.cover ? (
							<Image
								source={{ uri: detail.cover }}
								style={[styles.cover, { backgroundColor: colors.surfaceMuted }]}
								resizeMode="cover"
							/>
						) : (
							<View
								style={[
									styles.cover,
									styles.coverEmpty,
									{ backgroundColor: colors.surfaceMuted },
								]}
							>
								<Ionicons name="film-outline" size={30} color={colors.textMuted} />
							</View>
						)}
						<View style={styles.heroText}>
							<Text style={[styles.title, { color: colors.text }]}>{detail.title}</Text>
							<View style={styles.metaRow}>
								{detail.rating ? (
									<View style={[styles.scorePill, { backgroundColor: gradients.rose[0] }]}>
										<Text style={styles.scoreText}>{detail.rating.toFixed(1)}</Text>
									</View>
								) : null}
								<Text style={[styles.metaText, { color: colors.textMuted }]}>
									{[
										detail.episodeText || `${episodes.length} 集`,
										detail.playCount ? `${detail.playCount} 热度` : '',
									]
										.filter(Boolean)
										.join(' · ')}
								</Text>
							</View>
							{detail.tags && detail.tags.length > 0 ? (
								<View style={styles.tagWrap}>
									{detail.tags.slice(0, 6).map((tag) => (
										<View
											key={tag}
											style={[
												styles.tag,
												{
													backgroundColor: isDark
														? 'rgba(255,255,255,0.08)'
														: 'rgba(255,255,255,0.7)',
													borderColor: colors.border,
												},
											]}
										>
											<Text style={[styles.tagText, { color: colors.textMuted }]}>{tag}</Text>
										</View>
									))}
								</View>
							) : null}
						</View>
					</View>

					{detail.intro ? (
						<View style={styles.introBox}>
							<Text style={[styles.sectionLabel, { color: colors.text }]}>剧情简介</Text>
							<Text style={[styles.intro, { color: colors.textMuted }]}>{detail.intro}</Text>
						</View>
					) : null}

					{/* 选集 */}
					<View style={styles.episodeHeader}>
						<Text style={[styles.sectionLabel, { color: colors.text }]}>
							选集{episodes.length ? ` · 共 ${episodes.length} 集` : ''}
						</Text>
						<Text style={[styles.freeHint, { color: colors.textMuted }]}>
							{freeHint > 0
								? `前 ${Math.min(freeHint, episodes.length || freeHint)} 集可直接播放`
								: '需在红果 App 内观看'}
						</Text>
					</View>

					{episodes.length === 0 ? (
						<Text style={[styles.intro, { color: colors.textMuted }]}>
							这部剧暂时拿不到选集列表，稍后再刷新试试
						</Text>
					) : (
						<View style={styles.episodeGrid}>
							{episodes.map((ep) => {
								const free = ep.free !== false && ep.index <= freeHint
								return (
									<Pressable
										key={`${ep.index}-${ep.videoId}`}
										onPress={() => openEpisode(ep)}
										style={({ pressed }) => [
											styles.episodeCell,
											{
												width: cellWidth,
												height: Math.max(44, cellWidth * 0.92),
												backgroundColor: isDark
													? 'rgba(255,255,255,0.06)'
													: 'rgba(255,255,255,0.72)',
												borderColor: colors.border,
												opacity: pressed ? 0.7 : 1,
											},
										]}
									>
										<Text
											style={[
												styles.episodeIndex,
												{ color: free ? colors.text : colors.textMuted },
											]}
										>
											{ep.index}
										</Text>
										{!free ? (
											<Ionicons
												name="lock-closed"
												size={10}
												color={colors.textMuted}
												style={styles.lockIcon}
											/>
										) : null}
									</Pressable>
								)
							})}
						</View>
					)}

					<Text style={[styles.footNote, { color: colors.textMuted }]}>
						{freeHint > 0
							? `游客可直接播放前 ${Math.min(freeHint, episodes.length || freeHint)} 集（官方网页端公开片源 360p）；后续剧集需在红果 App 内观看。`
							: '这部剧官网未开放公开片源，需在红果 App 内观看。'}
					</Text>
				</ScrollView>
			) : null}
		</View>
	)
}

export default DramaDetailScreen

const styles = StyleSheet.create({
	root: {
		flex: 1,
	},
	topBar: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: spacing.lg,
		paddingBottom: spacing.sm,
	},
	backBtn: {
		width: 38,
		height: 38,
		borderRadius: 19,
		alignItems: 'center',
		justifyContent: 'center',
	},
	topTitle: {
		flex: 1,
		fontSize: 16,
		fontWeight: '700',
		textAlign: 'center',
		marginHorizontal: spacing.sm,
	},
	centerBox: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: spacing.xl,
	},
	centerText: {
		fontSize: 13,
		textAlign: 'center',
		marginTop: spacing.sm,
		lineHeight: 20,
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
	content: {
		paddingHorizontal: spacing.lg,
		paddingTop: spacing.sm,
	},
	hero: {
		flexDirection: 'row',
	},
	cover: {
		width: 112,
		height: 156,
		borderRadius: radius.md,
	},
	coverEmpty: {
		alignItems: 'center',
		justifyContent: 'center',
	},
	heroText: {
		flex: 1,
		marginLeft: spacing.md,
	},
	title: {
		fontSize: 19,
		fontWeight: '800',
		letterSpacing: -0.2,
		lineHeight: 26,
	},
	metaRow: {
		flexDirection: 'row',
		alignItems: 'center',
		marginTop: spacing.sm,
	},
	scorePill: {
		paddingHorizontal: 7,
		paddingVertical: 2,
		borderRadius: radius.xs,
		marginRight: spacing.sm,
	},
	scoreText: {
		fontSize: 11,
		fontWeight: '800',
		color: '#FFFFFF',
	},
	metaText: {
		fontSize: 12,
		flexShrink: 1,
	},
	tagWrap: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		marginTop: spacing.sm,
	},
	tag: {
		paddingHorizontal: spacing.sm,
		paddingVertical: 3,
		borderRadius: radius.pill,
		borderWidth: strokeWidth,
		marginRight: spacing.xs,
		marginBottom: spacing.xs,
	},
	tagText: {
		fontSize: 10.5,
	},
	introBox: {
		marginTop: spacing.lg,
	},
	sectionLabel: {
		fontSize: 15,
		fontWeight: '800',
		marginBottom: spacing.sm,
	},
	intro: {
		fontSize: 13,
		lineHeight: 21,
	},
	episodeHeader: {
		flexDirection: 'row',
		alignItems: 'baseline',
		justifyContent: 'space-between',
		marginTop: spacing.lg,
	},
	freeHint: {
		fontSize: 11,
	},
	episodeGrid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: spacing.sm,
		marginTop: spacing.sm,
	},
	episodeCell: {
		borderRadius: radius.sm,
		borderCurve: 'continuous',
		borderWidth: strokeWidth,
		alignItems: 'center',
		justifyContent: 'center',
	},
	episodeIndex: {
		fontSize: 14,
		fontWeight: '700',
	},
	lockIcon: {
		position: 'absolute',
		right: 4,
		top: 4,
	},
	footNote: {
		fontSize: 11,
		lineHeight: 17,
		marginTop: spacing.lg,
		textAlign: 'center',
	},
})
