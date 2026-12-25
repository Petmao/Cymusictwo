import { DramaError, DramaItem, searchDrama } from '@/cloud/drama'
import { radius, spacing, strokeWidth } from '@/constants/tokens'
import { useAppTheme } from '@/hooks/useAppTheme'
import { Ionicons } from '@expo/vector-icons'
import { router } from 'expo-router'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
	ActivityIndicator,
	FlatList,
	Image,
	Pressable,
	StyleSheet,
	Text,
	TextInput,
	View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

/**
 * 短剧搜索。400ms 防抖 + 请求序号防竞态；翻页用服务端返回的 cursor。
 */
const DramaSearchScreen = () => {
	const insets = useSafeAreaInsets()
	const { colors, gradients, isDark } = useAppTheme()

	const [keyword, setKeyword] = useState('')
	const [items, setItems] = useState<DramaItem[]>([])
	const [cursor, setCursor] = useState('')
	const [hasMore, setHasMore] = useState(false)
	const [loading, setLoading] = useState(false)
	const [loadingMore, setLoadingMore] = useState(false)
	const [error, setError] = useState<string>('')
	const [searched, setSearched] = useState(false)

	const seq = useRef(0)
	const queryRef = useRef('')
	const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

	const runSearch = useCallback(async (raw: string) => {
		const q = raw.trim()
		queryRef.current = q
		const mySeq = ++seq.current
		if (!q) {
			setItems([])
			setCursor('')
			setHasMore(false)
			setError('')
			setSearched(false)
			setLoading(false)
			return
		}
		setLoading(true)
		setError('')
		setSearched(true)
		try {
			const page = await searchDrama(q, 1, '')
			if (mySeq !== seq.current) return
			setItems(page.items)
			setCursor(page.cursor || '')
			setHasMore(!!page.hasMore && !!page.cursor)
		} catch (err: any) {
			if (mySeq !== seq.current) return
			setItems([])
			setHasMore(false)
			setError(err instanceof DramaError ? err.message : '搜索失败，请稍后重试')
		} finally {
			if (mySeq === seq.current) setLoading(false)
		}
	}, [])

	const onChange = useCallback(
		(text: string) => {
			setKeyword(text)
			if (timerRef.current) clearTimeout(timerRef.current)
			timerRef.current = setTimeout(() => runSearch(text), 380)
		},
		[runSearch],
	)

	useEffect(
		() => () => {
			if (timerRef.current) clearTimeout(timerRef.current)
			seq.current += 1
		},
		[],
	)

	const loadMore = useCallback(async () => {
		const q = queryRef.current
		if (!q || !hasMore || !cursor || loading || loadingMore) return
		const mySeq = seq.current
		setLoadingMore(true)
		try {
			const page = await searchDrama(q, 1, cursor)
			if (mySeq !== seq.current) return
			setItems((prev) => {
				const seen = new Set(prev.map((it) => it.id))
				const next = [...prev]
				page.items.forEach((it) => {
					if (!seen.has(it.id)) {
						seen.add(it.id)
						next.push(it)
					}
				})
				return next
			})
			setCursor(page.cursor || '')
			setHasMore(!!page.hasMore && !!page.cursor)
		} catch {
			// 翻页失败保留已有结果
		} finally {
			setLoadingMore(false)
		}
	}, [cursor, hasMore, loading, loadingMore])

	const renderRow = useCallback(
		({ item }: { item: DramaItem }) => (
			<Pressable
				style={({ pressed }) => [
					styles.row,
					{
						borderColor: colors.border,
						backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.66)',
						opacity: pressed ? 0.8 : 1,
					},
				]}
				onPress={() =>
					router.push({
						pathname: '/(modals)/dramaDetail',
						params: { seriesId: item.id, title: item.title },
					})
				}
			>
				{item.cover ? (
					<Image source={{ uri: item.cover }} style={styles.cover} resizeMode="cover" />
				) : (
					<View style={[styles.cover, styles.coverEmpty, { backgroundColor: colors.surfaceMuted }]}>
						<Ionicons name="film-outline" size={20} color={colors.textMuted} />
					</View>
				)}
				<View style={styles.rowText}>
					<Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={2}>
						{item.title}
					</Text>
					<Text style={[styles.rowSub, { color: colors.textMuted }]} numberOfLines={1}>
						{[item.episodeText, item.finished ? '已完结' : '', item.tags.slice(0, 2).join(' · ')]
							.filter(Boolean)
							.join(' · ') || '红果短剧'}
					</Text>
					{item.intro ? (
						<Text style={[styles.rowIntro, { color: colors.textMuted }]} numberOfLines={1}>
							{item.intro}
						</Text>
					) : null}
				</View>
				<Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
			</Pressable>
		),
		[colors.border, colors.surfaceMuted, colors.text, colors.textMuted, isDark],
	)

	return (
		<View style={[styles.root, { backgroundColor: colors.background }]}>
			<View style={[styles.topBar, { paddingTop: insets.top + spacing.sm }]}>
				<Pressable
					style={[styles.backBtn, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.7)' }]}
					onPress={() => router.back()}
					hitSlop={8}
				>
					<Ionicons name="chevron-back" size={22} color={colors.text} />
				</Pressable>
				<View
					style={[
						styles.inputWrap,
						{
							backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.8)',
							borderColor: colors.border,
						},
					]}
				>
					<Ionicons name="search" size={16} color={colors.textMuted} />
					<TextInput
						style={[styles.input, { color: colors.text }]}
						value={keyword}
						onChangeText={onChange}
						placeholder="搜剧名、题材，如「总裁」「重生」"
						placeholderTextColor={colors.placeholder}
						autoFocus
						autoCorrect={false}
						returnKeyType="search"
						onSubmitEditing={() => runSearch(keyword)}
						clearButtonMode="while-editing"
					/>
				</View>
			</View>

			{loading ? (
				<View style={styles.stateBox}>
					<ActivityIndicator color={colors.primary} />
				</View>
			) : error ? (
				<View style={styles.stateBox}>
					<Text style={[styles.stateText, { color: colors.textMuted }]}>{error}</Text>
					<Pressable
						style={[styles.retryBtn, { backgroundColor: gradients.rose[0] }]}
						onPress={() => runSearch(keyword)}
					>
						<Text style={styles.retryText}>重试</Text>
					</Pressable>
				</View>
			) : (
				<FlatList
					data={items}
					keyExtractor={(item) => item.id}
					renderItem={renderRow}
					contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 40 }]}
					keyboardShouldPersistTaps="handled"
					onEndReached={loadMore}
					onEndReachedThreshold={0.4}
					showsVerticalScrollIndicator={false}
					ListEmptyComponent={
						<View style={styles.stateBox}>
							<Text style={[styles.stateText, { color: colors.textMuted }]}>
								{searched ? (keyword.trim() ? '没有找到相关短剧，换个关键词试试' : '') : '输入关键词搜索红果短剧'}
							</Text>
						</View>
					}
					ListFooterComponent={
						loadingMore ? (
							<View style={styles.footer}>
								<ActivityIndicator color={colors.textMuted} />
							</View>
						) : null
					}
				/>
			)}
		</View>
	)
}

export default DramaSearchScreen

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
		marginRight: spacing.sm,
	},
	inputWrap: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		height: 40,
		paddingHorizontal: spacing.md,
		borderRadius: radius.pill,
		borderWidth: strokeWidth,
	},
	input: {
		flex: 1,
		marginLeft: spacing.sm,
		fontSize: 14,
		padding: 0,
	},
	listContent: {
		paddingHorizontal: spacing.lg,
		paddingTop: spacing.sm,
	},
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		borderRadius: radius.lg,
		borderCurve: 'continuous',
		borderWidth: strokeWidth,
		padding: spacing.sm,
		marginBottom: spacing.sm,
	},
	cover: {
		width: 56,
		height: 78,
		borderRadius: radius.sm,
	},
	coverEmpty: {
		alignItems: 'center',
		justifyContent: 'center',
	},
	rowText: {
		flex: 1,
		marginHorizontal: spacing.sm,
	},
	rowTitle: {
		fontSize: 14.5,
		fontWeight: '700',
		lineHeight: 20,
	},
	rowSub: {
		fontSize: 11.5,
		marginTop: 4,
	},
	rowIntro: {
		fontSize: 11,
		marginTop: 3,
	},
	stateBox: {
		paddingTop: 72,
		alignItems: 'center',
		paddingHorizontal: spacing.xl,
	},
	stateText: {
		fontSize: 13,
		textAlign: 'center',
		lineHeight: 20,
	},
	retryBtn: {
		marginTop: spacing.md,
		paddingHorizontal: 22,
		paddingVertical: 9,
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
})
