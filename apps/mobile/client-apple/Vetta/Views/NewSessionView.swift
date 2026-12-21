import SwiftUI
import VettaKit

/// The root slot with no session in it: a blank page for starting one in a conversation or a project.
/// Until a desktop is paired it only shows how to pair.
struct NewSessionView: View {
	@Environment(AppModel.self) private var model
	@Environment(Router.self) private var router
	@Environment(\.horizontalSizeClass) private var horizontalSizeClass
	@Environment(\.slotWidth) private var slotWidth
	/// Where the session starts: a project, or a workspace's conversations.
	@State private var target: SessionTarget
	/// Empty keeps the desktop's default model and thinking level.
	@State private var modelChoice = ModelChoice()
	@State private var pickingModel = false
	@State private var pickingProject = false
	@State private var composer = ComposerController()
	@State private var pageWidth: CGFloat = 0
	@State private var keyboardUp = false

	init(target: SessionTarget = .mainConversation) {
		_target = State(initialValue: target)
	}

	private var offline: Bool { LinkIndicator(model.link) == .offline }
	private var isRegular: Bool { horizontalSizeClass == .regular }
	private var effectivePageWidth: CGFloat { slotWidth > 0 ? slotWidth : pageWidth }

	var body: some View {
		Group {
			if model.paired {
				welcome
			} else {
				UnpairedView()
					.opacity(model.ready ? 1 : 0)
			}
		}
		.background {
			WelcomeBackdrop(isRegular: isRegular, paused: keyboardUp)
				.ignoresSafeArea()
		}
		.onGeometryChange(for: CGFloat.self, of: \.size.width) { pageWidth = $0 }
		.navigationBarTitleDisplayMode(.inline)
		.toolbarBackground(.hidden, for: .navigationBar)
		.toolbar {
			if model.paired {
				ToolbarItem(placement: .topBarLeading) { DrawerButton() }
				// Where the chat keeps its model, so both pages switch it in the same place.
				ToolbarItem(placement: .topBarLeading) { modelMenu }
					.sharedBackgroundVisibility(.hidden)
			}
		}
		.onAppear {
			guard let start = router.failedStart else {
				modelChoice = model.lastModelChoice.available(in: model.newSessionModels)
				return
			}
			router.failedStart = nil
			composer.draft = start.draft
			target = start.target
			modelChoice = start.modelChoice
		}
		// A remembered model the desktop has since dropped falls back to its default.
		// A workspace the desktop has since dropped falls back to the main one.
		.onChange(of: model.spaces) {
			target = target.normalized(model.workspaces)
		}
		.onChange(of: model.newSessionModels) { _, options in
			modelChoice = modelChoice.available(in: options)
		}
		.task(id: model.online) {
			guard model.online else { return }
			async let projects: Void = model.refreshProjects()
			await model.loadNewSessionModels()
			await projects
		}
	}

	private var welcome: some View {
		let cards = TaskBoard.cards(model.sessions, conversationCwd: model.conversationCwd)
		return VStack(alignment: .leading, spacing: 0) {
			if isRegular { Spacer(minLength: 28) }
			VStack(alignment: isRegular ? .center : .leading, spacing: 0) {
				if isRegular {
					Image("VettaMark")
						.resizable()
						.scaledToFit()
						.frame(width: 44, height: 44)
						.padding(.bottom, 20)
						.accessibilityHidden(true)
				} else if cards.isEmpty {
					// With nothing on the board the avatar has no header to sit in; it greets from the top.
					// Asleep only once the link has failed, not while the first connect is under way.
					BotAvatar(size: 40, asleep: offline, blinksOnAppear: 3)
						.padding(.bottom, 18)
				}
				greeting
				locationMenu
					.padding(.top, isRegular ? 14 : 18)
			}
			.frame(maxWidth: .infinity, alignment: isRegular ? .center : .leading)
			Spacer(minLength: 28)
			// Typing is about the new session; the board steps aside for the keyboard.
			if !keyboardUp {
				BoardSummary(cards: cards, avatarAsleep: offline)
					// Clear of the composer, which has no top margin of its own.
					.padding(.bottom, 14)
					.transition(.opacity)
			}
		}
		.padding(.horizontal, isRegular ? 56 : 24)
		.padding(.top, 12)
		.padding(.bottom, 12)
		.frame(maxWidth: .infinity, alignment: .leading)
		.contentShape(Rectangle())
		.onTapGesture { dismissKeyboard() }
		.animation(.snappy, value: keyboardUp)
		.onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { notification in
			// Ignore iPad hardware-keyboard shortcut bars (~55pt) so tapping the field with
			// an external keyboard does not thrash the welcome layout.
			let height = (notification.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect)?.height ?? 0
			if height > 120, !keyboardUp { keyboardUp = true }
		}
		.onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
			if keyboardUp { keyboardUp = false }
		}
		// Until the desktop answers, the link pill stands where the composer goes: it spins
		// while connecting and, once the link has failed, offers a reconnect.
		.safeAreaInset(edge: .bottom, spacing: 0) {
			Group {
				if model.online {
					ChatInputBar(composer: composer, placeholder: L10n.Chat.composerPlaceholder, skillScope: target.projectCwd) { sent in
						send(sent)
					}
				} else {
					LinkPill()
						.frame(maxWidth: .infinity)
						.padding(.bottom, 8)
				}
			}
			.padding(.horizontal, isRegular ? 44 : 0)
			.animation(.snappy, value: model.online)
		}
	}

	/// Quiet, borderless editorial greeting on regular iPad widths; two-line gradient stack on compact widths.
	@ViewBuilder
	private var greeting: some View {
		if isRegular {
			VStack(alignment: .center, spacing: 8) {
				Text(L10n.NewSession.greeting)
					.font(.system(size: 16, weight: .regular))
					.tracking(1.2)
					.foregroundStyle(Theme.dim)
				Text(L10n.NewSession.subtitle)
					.font(.system(size: 36, weight: .medium))
					.tracking(-0.6)
					.foregroundStyle(Theme.ink)
			}
			.multilineTextAlignment(.center)
			.accessibilityElement(children: .combine)
			.accessibilityAddTraits(.isHeader)
		} else {
			VStack(alignment: .leading, spacing: 2) {
				Text(L10n.NewSession.greeting)
					.foregroundStyle(Theme.ink)
				Text(L10n.NewSession.subtitle)
					.foregroundStyle(LinearGradient(colors: [Theme.greetingStart, Theme.greetingEnd], startPoint: .leading, endPoint: .trailing))
			}
			.font(.system(size: 34, weight: .semibold))
			.multilineTextAlignment(.leading)
			.accessibilityElement(children: .combine)
			.accessibilityAddTraits(.isHeader)
		}
	}

	private var modelMenu: some View {
		let options = model.newSessionModels
		let name = options.first { $0.key == modelChoice.modelKey }?.name ?? L10n.NewSession.defaultModel
		let text = modelChoice.thinkingLevel.map { "\(name) · \(L10n.Chat.level($0))" } ?? name
		return Button { pickingModel = true } label: {
			ModelTitle(title: L10n.NewSession.title, detail: text, online: model.online, picks: !options.isEmpty)
				// A toolbar item only gets its ideal width; cap at 420pt so sidebar expand keeps this width constant.
				.frame(width: CGFloat(AdaptiveLayout.toolbarTitleWidth(pageWidth: effectivePageWidth, hasDrawerButton: true, trailingSlots: 0)), alignment: .leading)
		}
		.buttonStyle(.plain)
		// A kept list can still be browsed offline; the sheet waits for one that is on its way.
		.disabled(!model.online && options.isEmpty)
		.accessibilityLabel(L10n.Chat.model)
		.accessibilityValue(text)
		.accessibilityIdentifier("newSession.model")
		.sheet(isPresented: $pickingModel) {
			ModelSheet(options: options, choice: modelChoice, offersDefault: true) { modelChoice = $0 }
		}
	}

	private var locationMenu: some View {
		let name = targetName
		return Group {
			if isRegular {
				Button { pickingProject = true } label: {
					MenuChip(symbol: target.projectCwd == nil ? "bubble.left" : "folder", text: name)
						.foregroundStyle(Theme.dim)
						.padding(.horizontal, 12)
						.padding(.vertical, 6)
						.contentShape(.rect)
				}
				.buttonStyle(.plain)
			} else {
				Button { pickingProject = true } label: {
					MenuChip(symbol: target.projectCwd == nil ? "bubble.left" : "folder", text: name)
				}
				.buttonStyle(.glass)
			}
		}
		.accessibilityLabel(L10n.NewSession.location)
		.accessibilityValue(name)
		.accessibilityIdentifier("newSession.location")
		.sheet(isPresented: $pickingProject) {
			ProjectSheet(selection: target.scope) { scope in
				target = SessionTarget(scope)
			}
		}
	}

	/// A project's name, or the conversations, with their workspace once there are several.
	private var targetName: String {
		switch target {
		case let .project(cwd): projectName(cwd)
		case let .conversation(spaceId):
			model.workspaces.hasCustom ? L10n.Space.conversations(in: model.workspaces.workspace(spaceId)) : L10n.Home.conversation
		}
	}

	private func projectName(_ cwd: String) -> String {
		model.projects.first { $0.cwd == cwd }?.name
			?? model.sessions.first { $0.projectCwd == cwd }?.projectName
			?? URL(fileURLWithPath: cwd).lastPathComponent
	}

	/// Opens the chat at once; the desktop creates the session behind it.
	private func send(_ sent: PromptDraft) {
		let start = NewSessionStart(draft: sent, target: target, modelChoice: modelChoice)
		var localId = ""
		guard let id = model.startSession(
			sent.promptText,
			target: target,
			modelKey: modelChoice.modelKey,
			thinkingLevel: modelChoice.thinkingLevel,
			attachments: sent.attachments,
			onFailure: { [router] in router.returnToNewSession(start, from: localId) }
		) else { return }
		localId = id
		router.show(id)
	}
}

/// New Session's choices, kept to put back if starting the session fails.
struct NewSessionStart {
	var draft: PromptDraft
	var target: SessionTarget
	var modelChoice: ModelChoice
}

/// A picker's label on New Session: icon, current choice, chevron.
private struct MenuChip: View {
	var symbol: String
	var text: String

	var body: some View {
		HStack(spacing: 5) {
			Image(systemName: symbol)
			Text(text).lineLimit(1)
			Image(systemName: "chevron.up.chevron.down").font(.caption2.weight(.semibold))
		}
		.font(.subheadline.weight(.medium))
		.padding(.horizontal, 2)
	}
}

/// Restrained top-down Bayer mosaic dissolve paired with gentle grid-snapped pixel snow
/// (inspired by openvetta.com) over `Theme.page`. Fades cleanly into the plain page well
/// above the task board and composer, adapts density/intensity for iPhone and iPad in both
/// light and dark modes, and pauses animation for Reduce Motion, keyboard focus, or background.
private struct WelcomeBackdrop: View {
	@Environment(\.colorScheme) private var colorScheme
	@Environment(\.accessibilityReduceMotion) private var reduceMotion
	@Environment(\.scenePhase) private var scenePhase
	var isRegular: Bool
	var paused: Bool
	@State private var lit = false

	var body: some View {
		GeometryReader { proxy in
			let size = proxy.size
			let dark = colorScheme == .dark
			let bandHeight = min(size.height * (isRegular ? 0.38 : 0.44), isRegular ? 360 : 380)
			let snowHeight = min(size.height * (isRegular ? 0.44 : 0.48), isRegular ? 440 : 420)

			ZStack(alignment: .top) {
				Theme.page

				// Quiet atmospheric wash behind the top mosaic, fading cleanly into `Theme.page`.
				LinearGradient(
					colors: [Theme.welcomeViolet, Theme.welcomeBlue],
					startPoint: .topLeading,
					endPoint: .trailing
				)
				.frame(height: bandHeight)
				.mask {
					LinearGradient(
						stops: [
							.init(color: .black, location: 0),
							.init(color: .black.opacity(0.55), location: 0.42),
							.init(color: .clear, location: 1),
						],
						startPoint: .top,
						endPoint: .bottom
					)
				}
				.opacity(lit ? washOpacity(dark: dark) : 0)
				.animation(.easeOut(duration: 0.8), value: lit)

				// Pre-rendered 4×4 Bayer ordered-dither mosaic dissolving downward.
				if size.width > 0, bandHeight > 0 {
					Image(uiImage: MosaicDissolveCache.image(
						width: size.width,
						height: bandHeight,
						dark: dark,
						isRegular: isRegular
					))
					.resizable()
					.interpolation(.none)
					.frame(width: size.width, height: bandHeight)
					.opacity(lit ? 1 : 0)
					.animation(.easeOut(duration: 0.8), value: lit)

					// Gentle grid-snapped pixel snowfall in the upper zone.
					PixelSnowLayer(
						size: CGSize(width: size.width, height: snowHeight),
						dark: dark,
						isRegular: isRegular,
						reduceMotion: reduceMotion,
						paused: paused || scenePhase != .active
					)
					.frame(width: size.width, height: snowHeight)
					.opacity(lit ? 1 : 0)
					.animation(.easeOut(duration: 0.8), value: lit)
				}
			}
		}
		.allowsHitTesting(false)
		.accessibilityHidden(true)
		// On a cold start the main thread is busy for a while after the first frame (loading the
		// pairing, warming the keyboard); an animation begun then plays out unseen and the light
		// just pops in. Wait for the frames to flow before lighting up.
		.task {
			if !reduceMotion { await Self.steadyFrames() }
			var transaction = Transaction()
			transaction.disablesAnimations = reduceMotion
			withTransaction(transaction) { lit = true }
		}
	}

	private func washOpacity(dark: Bool) -> Double {
		if dark { return isRegular ? 0.14 : 0.22 }
		return isRegular ? 0.05 : 0.09
	}

	/// Returns once a few short sleeps in a row come back on time, or after two seconds at most.
	private static func steadyFrames() async {
		let clock = ContinuousClock()
		let deadline = clock.now + .seconds(2)
		var onTime = 0
		while onTime < 3, clock.now < deadline {
			let start = clock.now
			try? await Task.sleep(for: .milliseconds(16))
			onTime = clock.now - start < .milliseconds(40) ? onTime + 1 : 0
		}
	}
}

/// Pre-renders the top multi-stop Bayer pixel-dissolve band into a cached bitmap keyed by
/// quantized dimensions and appearance so typing, focus, and animation never redraw the grid.
private enum MosaicDissolveCache {
	private struct Key: Hashable {
		let width: Int
		let height: Int
		let dark: Bool
		let isRegular: Bool
	}

	private struct RGBA {
		let r: Double
		let g: Double
		let b: Double
		let a: Double
	}

	private static let bayer4: [[Double]] = [
		[0, 8, 2, 10],
		[12, 4, 14, 6],
		[3, 11, 1, 9],
		[15, 7, 13, 5],
	]

	private static var cache: [Key: UIImage] = [:]

	static func image(width: CGFloat, height: CGFloat, dark: Bool, isRegular: Bool) -> UIImage {
		let bucketW = max(24, Int((width / 24).rounded()) * 24)
		let bucketH = max(24, Int((height / 24).rounded()) * 24)
		let key = Key(width: bucketW, height: bucketH, dark: dark, isRegular: isRegular)
		if let existing = cache[key] { return existing }

		// Cap cache entries across rotations and Split View resizes.
		if cache.count >= 8 { cache.removeAll(keepingCapacity: true) }

		let renderSize = CGSize(width: CGFloat(bucketW), height: CGFloat(bucketH))
		let format = UIGraphicsImageRendererFormat.default()
		format.opaque = false

		let image = UIGraphicsImageRenderer(size: renderSize, format: format).image { ctx in
			let cg = ctx.cgContext
			let cell: CGFloat = 4
			let cols = Int(ceil(renderSize.width / cell))
			let rows = Int(ceil(renderSize.height / cell))
			let intensity: Double = isRegular ? 0.72 : 1.0

			// Multi-stop palette: transparent -> deep indigo -> violet/blue -> dusty rose -> warm peach-amber.
			let darkPalette: [RGBA] = [
				RGBA(r: 0.15, g: 0.12, b: 0.34, a: 0.56 * intensity), // 1: midnight indigo
				RGBA(r: 0.31, g: 0.24, b: 0.64, a: 0.74 * intensity), // 2: rich violet-indigo
				RGBA(r: 0.57, g: 0.38, b: 0.60, a: 0.80 * intensity), // 3: muted rose-mauve
				RGBA(r: 0.85, g: 0.62, b: 0.46, a: 0.86 * intensity), // 4: warm apricot-amber
			]
			let lightPalette: [RGBA] = [
				RGBA(r: 0.68, g: 0.66, b: 0.92, a: 0.22 * intensity), // 1: mist lavender
				RGBA(r: 0.50, g: 0.46, b: 0.86, a: 0.28 * intensity), // 2: periwinkle violet
				RGBA(r: 0.76, g: 0.52, b: 0.68, a: 0.30 * intensity), // 3: dusty rose
				RGBA(r: 0.89, g: 0.63, b: 0.46, a: 0.36 * intensity), // 4: soft peach-gold
			]
			let palette = dark ? darkPalette : lightPalette

			// Cool indigo-blue tint blended into stop 2 on the left side for extra chromatic depth.
			let coolAccent = dark
				? RGBA(r: 0.24, g: 0.37, b: 0.82, a: 0.72 * intensity)
				: RGBA(r: 0.38, g: 0.52, b: 0.88, a: 0.26 * intensity)

			for row in 0 ..< rows {
				let y = CGFloat(row) * cell
				let ny = Double((y + cell * 0.5) / renderSize.height)
				let bayerRow = bayer4[row & 3]

				for col in 0 ..< cols {
					let x = CGFloat(col) * cell
					let nx = Double((x + cell * 0.5) / renderSize.width)

					// Organic wave along the dissolve edge so it drifts naturally instead of a flat bar.
					let wave = 0.07 * sin(nx * .pi * 2.4 + 0.5) + 0.04 * cos(nx * .pi * 4.2)
					let effectiveY = min(1.0, max(0.0, ny + wave * ny))
					let falloff = pow(1.0 - effectiveY, 1.55)

					// Base cool field (stops 0 -> 1 -> 2) with subtle horizontal undulation.
					let ripple = 0.22 * sin(nx * .pi * 3.1 - 0.4) * cos(ny * .pi * 2.0) * falloff
					var level = falloff * 2.25 + ripple

					// Two localized warm accent lobes (top-center & top-right) rising into rose-mauve and peach-amber.
					let centerDist = hypot((nx - 0.48) / 0.25, (ny - 0.16) / 0.22)
					if centerDist < 1.0 {
						level += pow(1.0 - centerDist, 1.8) * 1.45
					}
					let rightDist = hypot((nx - 0.80) / 0.23, (ny - 0.09) / 0.25)
					if rightDist < 1.0 {
						level += pow(1.0 - rightDist, 1.65) * 1.95
					}

					level = min(4.0, max(0.0, level))
					let lo = Int(floor(level))
					let frac = level - Double(lo)
					let threshold = (bayerRow[col & 3] + 0.5) / 16.0
					let stop = min(4, lo + (frac > threshold ? 1 : 0))
					guard stop > 0 else { continue }

					var color = palette[stop - 1]
					// Gently shift the left-side mid-tone toward cool slate-blue.
					if stop == 2 {
						let coolMix = max(0.0, min(1.0, (0.45 - nx) / 0.45)) * 0.55
						color = RGBA(
							r: color.r + (coolAccent.r - color.r) * coolMix,
							g: color.g + (coolAccent.g - color.g) * coolMix,
							b: color.b + (coolAccent.b - color.b) * coolMix,
							a: color.a
						)
					}

					// Soft fade on the lowest 12% so stray pixels dissolve smoothly into `Theme.page`.
					let bottomFade = ny > 0.88 ? max(0.0, (1.0 - ny) / 0.12) : 1.0
					let alpha = color.a * bottomFade
					guard alpha > 0.01 else { continue }

					cg.setFillColor(red: color.r, green: color.g, blue: color.b, alpha: alpha)
					cg.fill(CGRect(x: x, y: y, width: cell, height: cell))
				}
			}
		}

		cache[key] = image
		return image
	}
}

/// Grid-snapped pixel snow matching openvetta.com's `PixelSnow` (deterministic Park-Miller PRNG,
/// 3pt grid snap, gentle sinusoidal sway, smooth vertical dissolve, 24fps cap, Reduce Motion aware).
private struct PixelSnowLayer: View {
	private struct Flake {
		let x0: Double
		let y0: Double
		let size: Double
		let speed: Double
		let phase: Double
		let alpha: Double
	}

	let size: CGSize
	let dark: Bool
	let isRegular: Bool
	let reduceMotion: Bool
	let paused: Bool

	private var flakes: [Flake] {
		Self.generateFlakes(width: size.width, height: size.height, isRegular: isRegular)
	}

	var body: some View {
		let activeFlakes = flakes
		TimelineView(.animation(minimumInterval: 1.0 / 24.0, paused: reduceMotion || paused)) { timeline in
			let elapsed = reduceMotion ? 0 : timeline.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 3600)
			Canvas { context, canvasSize in
				let height = Double(canvasSize.height)
				guard height > 0 else { return }

				let grid = 3.0
				let baseOpacity: Double = dark ? (isRegular ? 0.30 : 0.38) : (isRegular ? 0.16 : 0.20)
				let baseColor: Color = dark
					? Color(red: 0.93, green: 0.92, blue: 1.0)
					: Color(red: 0.38, green: 0.40, blue: 0.72)

				for flake in activeFlakes {
					let span = height + flake.size
					let rawY = (flake.y0 + flake.speed * elapsed).truncatingRemainder(dividingBy: span) - flake.size
					let progress = max(0, min(1, rawY / height))
					let fadeIn = max(0, min(1, (rawY + flake.size) / 24.0))
					let fadeOut = pow(1.0 - progress, 1.4)
					let opacity = baseOpacity * flake.alpha * fadeIn * fadeOut
					guard opacity > 0.01 else { continue }

					let rawX = flake.x0 + 5.0 * sin(elapsed / 2.2 + flake.phase)
					let snappedX = (rawX / grid).rounded() * grid
					let snappedY = (rawY / grid).rounded() * grid
					let rect = CGRect(x: snappedX, y: snappedY, width: flake.size, height: flake.size)
					context.fill(Path(rect), with: .color(baseColor.opacity(opacity)))
				}
			}
		}
	}

	/// Deterministic Park-Miller LCG (seed 7, matching openvetta.com's PixelSnow).
	private static func generateFlakes(width: CGFloat, height: CGFloat, isRegular: Bool) -> [Flake] {
		let w = Double(width)
		let h = Double(height)
		guard w > 0, h > 0 else { return [] }

		let maxCount = isRegular ? 46 : 30
		let count = min(max(Int((w * h / 6200.0).rounded()), 16), maxCount)
		var seed: UInt64 = 7
		func nextRandom() -> Double {
			seed = (seed * 16807) % 0x7FFF_FFFF
			return Double(seed) / Double(0x7FFF_FFFF)
		}

		var result: [Flake] = []
		result.reserveCapacity(count)
		for _ in 0 ..< count {
			let x0 = nextRandom() * w
			let y0 = nextRandom() * h
			let size = nextRandom() < 0.15 ? 4.5 : 2.5
			let speed = 10.0 + 15.0 * nextRandom()
			let phase = 2.0 * .pi * nextRandom()
			let alpha = 0.55 + 0.45 * nextRandom()
			result.append(Flake(x0: x0, y0: y0, size: size, speed: speed, phase: phase, alpha: alpha))
		}
		return result
	}
}
