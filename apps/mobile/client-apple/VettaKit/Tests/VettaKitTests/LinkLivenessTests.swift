import Foundation
import Testing
@testable import VettaKit

/// A link whose socket died without knowing it (the app was suspended, the phone left the
/// network) still looks online; these are the checks that notice and reconnect.
@Suite(.serialized) struct LinkLivenessTests {
	@Test func silenceDropsTheSocketButAnInboundFrameOrASuspensionDoesNot() {
		var watch = SilenceWatch(silenceMs: 20_000, periodMs: 10_000, now: 0)
		let ticks = [10_000, 20_000, 30_000, 40_000].map { now -> Bool in
			if now == 20_000 { watch.inbound(at: 12_000) }
			return watch.tick(at: Double(now))
		}
		#expect(ticks == [false, false, false, true], "dropped 28 s after it last heard anything")

		var suspended = SilenceWatch(silenceMs: 20_000, periodMs: 10_000, now: 0)
		let afterSuspension = [300_000, 310_000, 320_000].map { suspended.tick(at: Double($0)) }
		#expect(afterSuspension == [false, false, true], "a tick five minutes late spanned a suspension")

		var onTime = SilenceWatch(silenceMs: 20_000, periodMs: 10_000, now: 0)
		let slightlyLate = [11_900, 23_800].map { onTime.tick(at: Double($0)) }
		#expect(slightlyLate == [false, true], "under two seconds late is still on time")
	}
}
