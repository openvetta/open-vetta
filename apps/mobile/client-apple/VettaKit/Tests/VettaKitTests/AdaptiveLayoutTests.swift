import Testing
import VettaKit

@Suite("AdaptiveLayout")
struct AdaptiveLayoutTests {
	@Test func keepsDrawerOnPhoneAndNarrowSplitView() {
		#expect(!AdaptiveLayout.showsSidebarBeside(windowWidth: 393, paired: true))
		#expect(!AdaptiveLayout.showsSidebarBeside(windowWidth: 680, paired: true))
		#expect(!AdaptiveLayout.showsSidebarBeside(windowWidth: 744, paired: true))
		#expect(!AdaptiveLayout.showsSidebarBeside(windowWidth: 767, paired: true))
	}

	@Test func pinsSidebarOnIpadWidthsOnlyWhenPaired() {
		#expect(AdaptiveLayout.showsSidebarBeside(windowWidth: 768, paired: true))
		#expect(AdaptiveLayout.showsSidebarBeside(windowWidth: 834, paired: true))
		#expect(AdaptiveLayout.showsSidebarBeside(windowWidth: 1032, paired: true))
		#expect(AdaptiveLayout.showsSidebarBeside(windowWidth: 1376, paired: true))
		#expect(!AdaptiveLayout.showsSidebarBeside(windowWidth: 1376, paired: false))
	}

	@Test func clampsSidebarWidthAcrossWindowSizes() {
		#expect(AdaptiveLayout.sidebarWidth(for: 768) == 320)
		#expect(AdaptiveLayout.sidebarWidth(for: 1032) == 320)
		#expect(AdaptiveLayout.sidebarWidth(for: 1194) == 358)
		#expect(AdaptiveLayout.sidebarWidth(for: 1376) == 380)
	}

	@Test func scalesTaskBoardColumnsWithWidth() {
		#expect(AdaptiveLayout.boardColumns(for: 393) == 2)
		#expect(AdaptiveLayout.boardColumns(for: 599) == 2)
		#expect(AdaptiveLayout.boardColumns(for: 600) == 3)
		#expect(AdaptiveLayout.boardColumns(for: 704) == 3)
		#expect(AdaptiveLayout.boardColumns(for: 899) == 3)
		#expect(AdaptiveLayout.boardColumns(for: 900) == 4)
		#expect(AdaptiveLayout.boardColumns(for: 1376) == 4)
	}

	@Test func reservesToolbarSpaceWithAndWithoutDrawerButton() {
		#expect(AdaptiveLayout.toolbarTitleWidth(pageWidth: 400, hasDrawerButton: true, trailingSlots: 0) == 290)
		#expect(AdaptiveLayout.toolbarTitleWidth(pageWidth: 400, hasDrawerButton: true, trailingSlots: 2) == 188)
		#expect(AdaptiveLayout.toolbarTitleWidth(pageWidth: 680, hasDrawerButton: false, trailingSlots: 2) == 530)
		#expect(AdaptiveLayout.toolbarTitleWidth(pageWidth: 200, hasDrawerButton: true, trailingSlots: 2) == 120)
	}
}
