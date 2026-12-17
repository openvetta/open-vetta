import SwiftUI
import VettaKit

/// Model and thinking level, picked from a sheet that rises from the bottom.
/// Follows the desktop's provider-group + favorites layout: two-pane rail on iPad,
/// horizontal category bar on iPhone, plus cross-provider search and one-tap starring.
struct ModelSheet: View {
	var options: [RemoteModelOption]
	/// Adds a first row for the desktop's default model (New Session).
	var offersDefault = false
	var onChange: (ModelChoice) -> Void

	@Environment(AppModel.self) private var model
	@Environment(\.dismiss) private var dismiss
	@Environment(\.horizontalSizeClass) private var horizontalSizeClass

	/// Follows each tap at once; the owner's choice may only catch up after a round trip.
	@State private var choice: ModelChoice
	@State private var tab: ModelPickerTab = .favorites
	@State private var tabInitialized = false
	@State private var query = ""

	init(options: [RemoteModelOption], choice: ModelChoice, offersDefault: Bool = false, onChange: @escaping (ModelChoice) -> Void) {
		self.options = options
		self.offersDefault = offersDefault
		self.onChange = onChange
		_choice = State(initialValue: choice)
	}

	private var searching: Bool { !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
	private var isRegular: Bool { horizontalSizeClass == .regular }
	private var current: RemoteModelOption? { options.first { $0.key == choice.modelKey } }

	var body: some View {
		let groups = ModelChoice.groups(options)
		let favorites = ModelChoice.favorites(in: options, keys: model.favoriteModelKeys)
		let levels = choice.levels(in: options)

		NavigationStack {
			Group {
				if options.isEmpty {
					HStack(spacing: 10) {
						ProgressView()
						Text(L10n.Chat.modelsLoading).foregroundStyle(.secondary)
					}
					.frame(maxWidth: .infinity, maxHeight: .infinity)
					.background(Theme.page)
				} else if isRegular && !searching {
					twoPaneLayout(groups: groups, favorites: favorites, levels: levels)
				} else {
					compactLayout(groups: groups, favorites: favorites, levels: levels)
				}
			}
			.searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: L10n.Chat.modelSearch)
			.navigationTitle(L10n.Chat.model)
			.navigationBarTitleDisplayMode(.inline)
			.toolbar {
				ToolbarItem(placement: .confirmationAction) {
					Button(L10n.Common.done) { dismiss() }
						.accessibilityIdentifier("modelSheet.done")
				}
			}
		}
		.presentationDetents(UIDevice.current.userInterfaceIdiom == .pad ? [.large] : [.medium, .large])
		.presentationDragIndicator(.visible)
		.presentationSizing(.page)
		.onAppear {
			initializeTabIfNeeded()
		}
		.onChange(of: options.count) {
			initializeTabIfNeeded()
		}
	}

	private func initializeTabIfNeeded() {
		guard !tabInitialized, !options.isEmpty else { return }
		tabInitialized = true
		tab = ModelChoice.initialTab(selectedKey: choice.modelKey, options: options, favorites: model.favoriteModelKeys)
	}

	// MARK: - iPad Two-Pane Layout (Left Provider Rail + Right Model List)

	private func twoPaneLayout(
		groups: [(provider: String, models: [RemoteModelOption])],
		favorites: [RemoteModelOption],
		levels: [String]
	) -> some View {
		HStack(spacing: 0) {
			ScrollView {
				VStack(alignment: .leading, spacing: 4) {
					railItem(
						tab: .favorites,
						title: L10n.Chat.modelFavorites,
						symbol: "star.fill",
						symbolColor: Theme.yellow,
						count: favorites.count
					)
					if !groups.isEmpty {
						Spacer().frame(height: 8)
						ForEach(groups, id: \.provider) { group in
							railItem(
								tab: .provider(group.provider),
								title: group.provider,
								symbol: nil,
								symbolColor: Theme.dim,
								count: group.models.count
							)
						}
					}
				}
				.padding(.horizontal, 12)
				.padding(.vertical, 12)
			}
			.frame(width: 204)
			.background(Theme.sidebar)

			List {
				if !levels.isEmpty {
					Section(L10n.Chat.thinkingLevel) {
						LevelPicker(levels: levels, selected: choice.thinkingLevel ?? current?.defaultThinkingLevel) { level in
							update { $0.thinkingLevel = level }
						}
						.listRowInsets(EdgeInsets())
					}
				}
				if offersDefault {
					Section {
						defaultRow
					}
				}
				activeTabSection(groups: groups, favorites: favorites)
			}
			.animation(.snappy, value: choice.modelKey)
			.animation(.snappy, value: tab)
		}
	}

	private func railItem(tab target: ModelPickerTab, title: String, symbol: String?, symbolColor: Color, count: Int) -> some View {
		let active = tab == target
		return Button {
			tapHaptic()
			tab = target
		} label: {
			HStack(spacing: 8) {
				if let symbol {
					Image(systemName: symbol)
						.font(.caption.weight(.semibold))
						.foregroundStyle(symbolColor)
				}
				Text(title)
					.font(.subheadline.weight(active ? .semibold : .regular))
					.foregroundStyle(active ? Theme.ink : Theme.ink2)
					.lineLimit(1)
				Spacer(minLength: 4)
				if count > 0 {
					Text("\(count)")
						.font(.caption2.monospacedDigit())
						.foregroundStyle(Theme.dim)
				}
			}
			.padding(.horizontal, 12)
			.padding(.vertical, 9)
			.background(active ? Theme.ink.opacity(0.10) : Color.clear, in: .rect(cornerRadius: 10, style: .continuous))
			.contentShape(.rect)
		}
		.buttonStyle(.plain)
	}

	// MARK: - iPhone & Search Layout

	private func compactLayout(
		groups: [(provider: String, models: [RemoteModelOption])],
		favorites: [RemoteModelOption],
		levels: [String]
	) -> some View {
		List {
			if !searching {
				Section {
					categoryStrip(groups: groups, favoritesCount: favorites.count)
						.listRowInsets(EdgeInsets(top: 6, leading: 0, bottom: 6, trailing: 0))
						.listRowBackground(Color.clear)
						.listRowSeparator(.hidden)
				}
			}
			if !levels.isEmpty {
				Section(L10n.Chat.thinkingLevel) {
					LevelPicker(levels: levels, selected: choice.thinkingLevel ?? current?.defaultThinkingLevel) { level in
						update { $0.thinkingLevel = level }
					}
					.listRowInsets(EdgeInsets())
				}
			}
			if offersDefault && !searching {
				Section {
					defaultRow
				}
			}
			if searching {
				searchResults(groups: groups)
			} else {
				activeTabSection(groups: groups, favorites: favorites)
			}
		}
		.animation(.snappy, value: choice.modelKey)
		.animation(.snappy, value: tab)
	}

	private func categoryStrip(groups: [(provider: String, models: [RemoteModelOption])], favoritesCount: Int) -> some View {
		ScrollView(.horizontal, showsIndicators: false) {
			HStack(spacing: 8) {
				categoryChip(
					target: .favorites,
					title: favoritesCount > 0 ? "\(L10n.Chat.modelFavorites) \(favoritesCount)" : L10n.Chat.modelFavorites,
					symbol: "star.fill",
					symbolColor: Theme.yellow
				)
				ForEach(groups, id: \.provider) { group in
					categoryChip(target: .provider(group.provider), title: group.provider, symbol: nil, symbolColor: Theme.dim)
				}
			}
			.padding(.horizontal, 16)
		}
	}

	private func categoryChip(target: ModelPickerTab, title: String, symbol: String?, symbolColor: Color) -> some View {
		let active = tab == target
		return Button {
			tapHaptic()
			tab = target
		} label: {
			HStack(spacing: 5) {
				if let symbol {
					Image(systemName: symbol)
						.font(.caption2.weight(.semibold))
						.foregroundStyle(active ? Theme.pillInk : symbolColor)
				}
				Text(title).lineLimit(1)
			}
			.font(.subheadline.weight(.medium))
			.foregroundStyle(active ? Theme.pillInk : Theme.ink2)
			.padding(.horizontal, 12)
			.padding(.vertical, 7)
			.background(active ? Theme.pill : Theme.card2, in: .capsule)
			.contentShape(.capsule)
		}
		.buttonStyle(.plain)
		.accessibilityAddTraits(active ? .isSelected : [])
	}

	// MARK: - Sections & Rows

	@ViewBuilder
	private func activeTabSection(
		groups: [(provider: String, models: [RemoteModelOption])],
		favorites: [RemoteModelOption]
	) -> some View {
		switch tab {
		case .favorites:
			if favorites.isEmpty {
				Section {
					ContentUnavailableView {
						Label(L10n.Chat.modelFavorites, systemImage: "star")
					} description: {
						Text(L10n.Chat.modelFavoritesEmpty)
					}
					.listRowBackground(Color.clear)
				}
			} else {
				Section(L10n.Chat.modelFavorites) {
					ForEach(favorites) { option in
						modelRow(option, showProvider: true)
					}
				}
			}
		case let .provider(provider):
			if let group = groups.first(where: { $0.provider == provider }) {
				Section(group.provider) {
					ForEach(group.models) { option in
						modelRow(option, showProvider: false)
					}
				}
			}
		}
	}

	@ViewBuilder
	private func searchResults(groups: [(provider: String, models: [RemoteModelOption])]) -> some View {
		let matched = groups.compactMap { group -> (provider: String, models: [RemoteModelOption])? in
			let filtered = group.models.filter { ModelChoice.matches($0, query: query) }
			return filtered.isEmpty ? nil : (group.provider, filtered)
		}
		if matched.isEmpty {
			Section {
				ContentUnavailableView.search(text: query)
					.listRowBackground(Color.clear)
			}
		} else {
			ForEach(matched, id: \.provider) { group in
				Section(group.provider) {
					ForEach(group.models) { option in
						modelRow(option, showProvider: false)
					}
				}
			}
		}
	}

	private var defaultRow: some View {
		Button {
			update { $0.pick(nil, in: options) }
		} label: {
			HStack(spacing: 12) {
				VStack(alignment: .leading, spacing: 2) {
					Text(L10n.NewSession.defaultModel).foregroundStyle(.primary)
					Text(L10n.NewSession.defaultModelHint).font(.caption).foregroundStyle(.secondary)
				}
				Spacer(minLength: 0)
				if choice.modelKey == nil {
					Image(systemName: "checkmark").font(.body.weight(.semibold))
				}
			}
			.contentShape(Rectangle())
		}
		.accessibilityAddTraits(choice.modelKey == nil ? .isSelected : [])
		.accessibilityIdentifier("modelSheet.model.default")
	}

	private func modelRow(_ option: RemoteModelOption, showProvider: Bool) -> some View {
		let selected = choice.modelKey == option.key
		let favorited = model.favoriteModelKeys.contains(option.key)
		return HStack(spacing: 12) {
			Button {
				update { $0.pick(option.key, in: options) }
			} label: {
				HStack(spacing: 10) {
					VStack(alignment: .leading, spacing: 2) {
						Text(option.name).foregroundStyle(.primary)
						if showProvider {
							Text(option.provider).font(.caption).foregroundStyle(.secondary)
						}
					}
					Spacer(minLength: 0)
					if selected {
						Image(systemName: "checkmark").font(.body.weight(.semibold))
					}
				}
				.contentShape(Rectangle())
			}
			.buttonStyle(.plain)
			.accessibilityAddTraits(selected ? .isSelected : [])
			.accessibilityIdentifier("modelSheet.model.\(option.key)")

			Button {
				tapHaptic()
				withAnimation(.snappy) { model.toggleFavoriteModel(option.key) }
			} label: {
				Image(systemName: favorited ? "star.fill" : "star")
					.font(.subheadline)
					.foregroundStyle(favorited ? Theme.yellow : Theme.faint)
					.frame(width: 32, height: 32)
					.contentShape(Rectangle())
			}
			.buttonStyle(.plain)
			.accessibilityLabel(favorited ? L10n.Chat.modelFavoriteRemove : L10n.Chat.modelFavoriteAdd)
			.accessibilityIdentifier("modelSheet.favorite.\(option.key)")
		}
	}

	private func update(_ change: (inout ModelChoice) -> Void) {
		var next = choice
		change(&next)
		guard next != choice else { return }
		choice = next
		onChange(next)
	}
}

/// The chosen model's thinking levels as a row of capsules.
private struct LevelPicker: View {
	var levels: [String]
	var selected: String?
	var onSelect: (String) -> Void

	var body: some View {
		ScrollView(.horizontal) {
			HStack(spacing: 8) {
				ForEach(levels, id: \.self) { level in
					let on = level == selected
					Button { onSelect(level) } label: {
						Text(L10n.Chat.level(level))
							.font(.subheadline.weight(.medium))
							.foregroundStyle(on ? Theme.pillInk : Theme.ink)
							.padding(.horizontal, 14)
							.frame(height: 34)
							.background(on ? Theme.pill : Theme.card2, in: .capsule)
					}
					.buttonStyle(.plain)
					.accessibilityAddTraits(on ? .isSelected : [])
					.accessibilityIdentifier("modelSheet.level.\(level)")
				}
			}
			.padding(.horizontal, 16)
			.padding(.vertical, 10)
		}
		.scrollIndicators(.hidden)
		.animation(.snappy, value: selected)
	}
}

/// A page's title with the model and thinking level under it, as the chat and New Session
/// show it at the top; tapping it opens the model sheet.
struct ModelTitle: View {
	var title: String
	var detail: String
	var online: Bool
	/// The chevron, while there is a list to pick from.
	var picks: Bool

	var body: some View {
		VStack(alignment: .leading, spacing: 1) {
			Text(title).font(.headline).lineLimit(1)
			HStack(spacing: 4) {
				Circle().fill(online ? Theme.green : Color.secondary).frame(width: 6, height: 6)
				Text(detail).lineLimit(1)
				if picks {
					Image(systemName: "chevron.down").font(.caption2.weight(.semibold))
				}
			}
			.font(.caption)
			.foregroundStyle(.secondary)
		}
	}
}
