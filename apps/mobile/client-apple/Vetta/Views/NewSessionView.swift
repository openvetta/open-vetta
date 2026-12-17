import SwiftUI
import VettaKit

/// The root slot with no session in it: a blank page for starting one in a conversation or a project.
/// Until a desktop is paired it only shows how to pair.
struct NewSessionView: View {
	@Environment(AppModel.self) private var model
	@Environment(Router.self) private var router
	@Environment(\.horizontalSizeClass) private var horizontalSizeClass
	/// Where the session starts: a project, or a workspace's conversations.
	@State private var target: SessionTarget
	/// Empty keeps the desktop's default model and thinking level.
	@State private var modelChoice = ModelChoice()
	@State private var pickingModel = false
	@State private var pickingProject = false
	@State private var draft = PromptDraft()
	@State private var pageWidth: CGFloat = 0
	@State private var keyboardUp = false

	init(target: SessionTarget = .mainConversation) {
		_target = State(initialValue: target)
	}

	private var offline: Bool { LinkIndicator(model.link) == .offline }
	private var isRegular: Bool { horizontalSizeClass == .regular }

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
			if UIDevice.current.userInterfaceIdiom == .pad {
				Theme.page.ignoresSafeArea()
			} else {
				WelcomeBackdrop().ignoresSafeArea()
			}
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
			draft = start.draft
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
			if isRegular { Spacer(minLength: 24) }
			VStack(alignment: isRegular ? .center : .leading, spacing: 0) {
				if isRegular {
					brandBadge
						.padding(.bottom, 22)
				} else if cards.isEmpty {
					// With nothing on the board the avatar has no header to sit in; it greets from the top.
					// Asleep only once the link has failed, not while the first connect is under way.
					BotAvatar(size: 40, asleep: offline, blinksOnAppear: 3)
						.padding(.bottom, 18)
				}
				greeting
				locationMenu
					.padding(.top, isRegular ? 20 : 18)
			}
			.frame(maxWidth: .infinity, alignment: isRegular ? .center : .leading)
			.background {
				if isRegular {
					PixelDissolveAura()
						.frame(width: 520, height: 300)
						.allowsHitTesting(false)
				}
			}
			Spacer(minLength: 24)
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
		.onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in keyboardUp = true }
		.onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in keyboardUp = false }
		// Until the desktop answers, the link pill stands where the composer goes: it spins
		// while connecting and, once the link has failed, offers a reconnect.
		.safeAreaInset(edge: .bottom, spacing: 0) {
			Group {
				if model.online {
					ChatInputBar(draft: $draft, placeholder: L10n.Chat.composerPlaceholder, skillScope: target.projectCwd) { sent in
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

	/// Refined editorial greeting: on iPad regular widths, a quiet tracked eyebrow over a
	/// crisp luminous display headline; on compact widths, the original two-line stack.
	@ViewBuilder
	private var greeting: some View {
		if isRegular {
			VStack(alignment: .center, spacing: 8) {
				Text(L10n.NewSession.greeting)
					.font(.system(size: 18, weight: .medium))
					.tracking(0.6)
					.foregroundStyle(Theme.dim)
				Text(L10n.NewSession.subtitle)
					.font(.system(size: 38, weight: .semibold))
					.tracking(-0.8)
					.foregroundStyle(
						LinearGradient(
							colors: [Theme.ink, Theme.greetingEnd],
							startPoint: .leading,
							endPoint: .trailing
						)
					)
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

	/// Vetta glitch-V mark seated on a subtle top-lit rounded-square pedestal.
	private var brandBadge: some View {
		ZStack {
			RoundedRectangle(cornerRadius: 18, style: .continuous)
				.fill(Theme.card.opacity(0.92))
				.overlay {
					RoundedRectangle(cornerRadius: 18, style: .continuous)
						.strokeBorder(
							LinearGradient(
								colors: [Color.white.opacity(0.18), Color(red: 47 / 255, green: 116 / 255, blue: 255 / 255).opacity(0.28), Theme.line.opacity(0.4)],
								startPoint: .topLeading,
								endPoint: .bottomTrailing
							),
							lineWidth: 1
						)
				}
				.shadow(color: Color(red: 47 / 255, green: 116 / 255, blue: 255 / 255).opacity(0.18), radius: 22, y: 6)
			Image("VettaMark")
				.resizable()
				.scaledToFit()
				.frame(width: 38, height: 38)
		}
		.frame(width: 62, height: 62)
		.accessibilityHidden(true)
	}

	private var modelMenu: some View {
		let options = model.newSessionModels
		let name = options.first { $0.key == modelChoice.modelKey }?.name ?? L10n.NewSession.defaultModel
		let text = modelChoice.thinkingLevel.map { "\(name) · \(L10n.Chat.level($0))" } ?? name
		return Button { pickingModel = true } label: {
			ModelTitle(title: L10n.NewSession.title, detail: text, online: model.online, picks: !options.isEmpty)
				// A toolbar item only gets its ideal width; cap at 420pt so sidebar expand keeps this width constant.
				.frame(width: CGFloat(AdaptiveLayout.toolbarTitleWidth(pageWidth: pageWidth, hasDrawerButton: true, trailingSlots: 0)), alignment: .leading)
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
		return Button { pickingProject = true } label: {
			MenuChip(symbol: target.projectCwd == nil ? "bubble.left" : "folder", text: name)
		}
		.buttonStyle(.glass)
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

/// Compact, restrained pixel-dissolve aura anchored directly behind the iPad greeting hero.
/// Uses a 4x4 ordered Bayer dither matrix on a fine micro-grid so the blue glow dissolves
/// cleanly into structured pixels without visual noise or spilling across the canvas.
private struct PixelDissolveAura: View {
	@Environment(\.colorScheme) private var colorScheme
	@Environment(\.accessibilityReduceMotion) private var reduceMotion
	@State private var lit = false

	private static let bayer4: [[Double]] = [
		[0, 8, 2, 10],
		[12, 4, 14, 6],
		[3, 11, 1, 9],
		[15, 7, 13, 5],
	]

	var body: some View {
		let dark = colorScheme == .dark
		ZStack {
			RadialGradient(
				stops: [
					.init(color: Color(red: 47 / 255, green: 116 / 255, blue: 255 / 255).opacity(dark ? 0.14 : 0.08), location: 0),
					.init(color: Theme.welcomeViolet.opacity(dark ? 0.06 : 0.04), location: 0.45),
					.init(color: .clear, location: 1),
				],
				center: UnitPoint(x: 0.5, y: 0.44),
				startRadius: 0,
				endRadius: 210
			)
			Canvas { context, size in
				let step: CGFloat = 8
				let pixel: CGFloat = 3.5
				let cx = size.width * 0.5
				let cy = size.height * 0.44
				let rx = size.width * 0.46
				let ry = size.height * 0.44
				let cols = Int(ceil(size.width / step))
				let rows = Int(ceil(size.height / step))
				let opacityScale: Double = dark ? 1.0 : 0.65

				for row in 0 ..< rows {
					let y = CGFloat(row) * step + step * 0.5
					let dy = (y - cy) / ry
					let bayerRow = Self.bayer4[row & 3]
					for col in 0 ..< cols {
						let x = CGFloat(col) * step + step * 0.5
						let dx = (x - cx) / rx
						let dist = hypot(dx, dy)
						guard dist < 0.92 else { continue }

						// Soft radial falloff quantized through the 4x4 Bayer matrix for ordered pixel dissolve.
						let strength = pow(max(0, 1.0 - dist / 0.92), 2.1)
						let threshold = (bayerRow[col & 3] + 0.5) / 16.0
						guard strength > threshold * 0.72 else { continue }

						let alpha = min(0.18, (0.04 + 0.16 * strength)) * opacityScale
						let violet = min(1, max(0, dist * 0.7))
						let r = (47.0 + (123.0 - 47.0) * violet) / 255.0
						let g = (116.0 + (77.0 - 116.0) * violet) / 255.0
						let b = (255.0 + (219.0 - 255.0) * violet) / 255.0

						let rect = CGRect(x: x - pixel * 0.5, y: y - pixel * 0.5, width: pixel, height: pixel)
						context.fill(Path(rect), with: .color(Color(red: r, green: g, blue: b).opacity(alpha)))
					}
				}
			}
		}
		.opacity(lit ? 1 : 0)
		.animation(.easeOut(duration: 0.6), value: lit)
		.task {
			var transaction = Transaction()
			transaction.disablesAnimations = reduceMotion
			withTransaction(transaction) { lit = true }
		}
	}
}

/// A violet-to-blue wash over the top of the page that fades into the background by
/// the middle, so the board and the composer sit on the plain page. Toned down in light
/// mode. It fades in once as the page opens and then holds still.
private struct WelcomeBackdrop: View {
	@Environment(\.colorScheme) private var colorScheme
	@Environment(\.accessibilityReduceMotion) private var reduceMotion
	@State private var lit = false

	var body: some View {
		ZStack {
			Color(uiColor: .systemBackground)
			LinearGradient(colors: [Theme.welcomeViolet, Theme.welcomeBlue], startPoint: .topLeading, endPoint: .trailing)
				.mask {
					LinearGradient(
						stops: [
							.init(color: .black, location: 0),
							.init(color: .black.opacity(0.7), location: 0.22),
							.init(color: .clear, location: 0.5),
						],
						startPoint: .top,
						endPoint: .bottom
					)
				}
				.opacity(lit ? (colorScheme == .dark ? 1 : 0.35) : 0)
				.animation(.easeOut(duration: 0.8), value: lit)
		}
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
