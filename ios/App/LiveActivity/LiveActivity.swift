import SwiftUI
import WidgetKit

@main
struct LiveActivityBundle: WidgetBundle {
    var body: some Widget {
        GameActivity()
    }
}

/// The game on the lock screen and in the Dynamic Island. The phone counts the clocks down by itself.
struct GameActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: LiveAttributes.self) { context in
            LockScreen(game: context.game)
                .activityBackgroundTint(Color.paper)
                .activitySystemActionForegroundColor(Color.ink)
        } dynamicIsland: { context in
            let game = context.game
            return DynamicIsland {
                // The corners are very round, and cut off whatever is put close to them.
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 8) {
                        Mark(game: game).frame(width: 16, height: 16)
                        Text(game.label).font(.subheadline.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.7)
                    }
                    .padding(.leading, 10)
                    .padding(.top, 4)
                    .dynamicTypeSize(...DynamicTypeSize.large)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Clock(game: game)
                        .font(.title2.weight(.heavy).width(.condensed))
                        .multilineTextAlignment(.trailing)
                        .padding(.trailing, 10)
                        .dynamicTypeSize(...DynamicTypeSize.large)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    Opened(game: game)
                }
            } compactLeading: {
                Mark(game: game).frame(width: 14, height: 14).padding(.leading, 4)
            } compactTrailing: {
                Group {
                    if game.pausedAt == nil {
                        // System timer text asks for all the room there is, so it has to be told how much it needs.
                        Clock(game: game)
                            .multilineTextAlignment(.trailing)
                            .frame(width: game.long ? 56 : 42)
                    } else {
                        Text("Paused")
                    }
                }
                .font(.body.weight(.bold).width(.condensed))
                .foregroundStyle(game.urgent ? Color.course : Color.ink)
                .padding(.trailing, 2)
                .dynamicTypeSize(...DynamicTypeSize.large)
            } minimal: {
                Mark(game: game).frame(width: 14, height: 14)
            }
            .keylineTint(game.urgent ? Color.course : Color.hunter)
        }
    }
}

/// The lower half of the island when it is held open. It may not get taller than 160 points, so large text takes the place of the bar.
struct Opened: View {
    let game: LiveAttributes.ContentState
    @Environment(\.dynamicTypeSize) private var size

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Title(game: game)
            Detail(game: game)
            if size <= .large { Progress(game: game) }
        }
        .padding(.horizontal, 10)
        .padding(.bottom, 8)
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
    }
}

/// It may not get taller than 160 points either, so from a certain size of text only what matters most stays.
struct LockScreen: View {
    let game: LiveAttributes.ContentState
    @Environment(\.dynamicTypeSize) private var size

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if size > .xxLarge { large } else { usual }
            Progress(game: game)
        }
        .padding(16)
        .foregroundStyle(Color.ink)
        // The tint alone lets the wallpaper through, and the words get hard to read.
        .background(Color.paper)
    }

    private var usual: some View {
        HStack(alignment: .top, spacing: 16) {
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 8) {
                    Mark(game: game).frame(width: 12, height: 12)
                    Text(game.who).font(.subheadline.weight(.semibold))
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(game.who)
                Title(game: game)
                Detail(game: game)
            }
            VStack(alignment: .trailing, spacing: 0) {
                Text(game.label).font(.subheadline)
                clock
                if let ping = game.pingAt, game.pausedAt == nil, ping > Date() {
                    Text("Ping \(timerInterval: min(game.startedAt, ping)...ping, countsDown: true)").font(.subheadline)
                }
            }
            .multilineTextAlignment(.trailing)
            .monospacedDigit()
            .lineLimit(1)
            .fixedSize(horizontal: false, vertical: true)
            .frame(width: 112, alignment: .trailing)
        }
    }

    private var large: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Mark(game: game).frame(width: 16, height: 16)
                Title(game: game)
                clock.multilineTextAlignment(.trailing).frame(width: game.long ? 112 : 82)
            }
            Detail(game: game)
        }
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
    }

    private var clock: some View {
        Clock(game: game).font(.system(size: 34, weight: .heavy).width(.condensed))
    }
}

/// Hunters are squares and runners are discs, as they are on the map.
struct Mark: View {
    let game: LiveAttributes.ContentState

    var body: some View {
        Group {
            switch game.side {
            case "hunter": Rectangle().fill(Color.hunter)
            case "runner": Circle().fill(Color.ink)
            default: Circle().strokeBorder(Color.ink, lineWidth: 2)
            }
        }
        .accessibilityElement()
        .accessibilityLabel(game.who)
    }
}

struct Title: View {
    let game: LiveAttributes.ContentState

    var body: some View {
        Text(game.title)
            .font(.title2.weight(.heavy).width(.condensed))
            .foregroundStyle(game.urgent ? Color.course : Color.ink)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct Detail: View {
    let game: LiveAttributes.ContentState

    var body: some View {
        Text(game.detail)
            .font(.subheadline)
            .foregroundStyle(Color.ink.opacity(0.75))
            .lineLimit(2)
            .minimumScaleFactor(0.8)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Counts down by itself, and stands still while the game is paused.
struct Clock: View {
    let game: LiveAttributes.ContentState

    var body: some View {
        Group {
            if let paused = game.pausedAt {
                // Timer text can be told when to pause, but it runs on when that was a while ago.
                let left = max(0, game.endsAt.timeIntervalSince(paused)).rounded(.up)
                Text(Duration.seconds(left), format: .time(pattern: left >= 3600 ? .hourMinuteSecond : .minuteSecond))
            } else {
                Text(timerInterval: game.span, countsDown: true)
            }
        }
        .monospacedDigit()
        .lineLimit(1)
    }
}

struct Progress: View {
    let game: LiveAttributes.ContentState

    var body: some View {
        Group {
            if let paused = game.pausedAt {
                ProgressView(value: min(1, max(0, paused.timeIntervalSince(game.startedAt) / max(1, game.endsAt.timeIntervalSince(game.startedAt)))))
            } else {
                ProgressView(timerInterval: game.span, countsDown: false, label: { EmptyView() }, currentValueLabel: { EmptyView() })
            }
        }
        .progressViewStyle(.linear)
        .tint(game.urgent ? Color.course : game.side == "hunter" ? Color.hunter : Color.ink)
        // Only the system's own bar moves by itself, and it has round ends. They are cut off here.
        .padding(.horizontal, -2)
        .clipped()
        .dynamicTypeSize(.large)
        .accessibilityHidden(true)
    }
}

extension ActivityViewContext<LiveAttributes> {
    /// Without news for a while, only the clock is still sure to be true.
    var game: LiveAttributes.ContentState {
        guard isStale else { return state }
        var old = state
        old.title = "No news for a while"
        old.detail = "Open Skiddadle to catch up"
        old.pingAt = nil
        old.urgent = false
        return old
    }
}

extension LiveAttributes.ContentState {
    /// A range that runs backwards would crash, and clocks can disagree.
    var span: ClosedRange<Date> { min(startedAt, endsAt)...endsAt }
    /// Whether the clock needs room for hours.
    var long: Bool { endsAt.timeIntervalSince(startedAt) >= 3600 }
    var label: String { pausedAt == nil ? clock : "Paused" }
    var who: String { side == "hunter" ? "Hunter" : side == "runner" ? "Runner" : "Watching" }
}

extension Color {
    static let hunter = Color(red: 1, green: 0.353, blue: 0.122)
    static let course = Color(light: UIColor(red: 0.769, green: 0, blue: 0.478, alpha: 1), dark: UIColor(red: 1, green: 0.361, blue: 0.737, alpha: 1))
    static let ink = Color(light: UIColor(white: 0.067, alpha: 1), dark: .white)
    static let paper = Color(light: .white, dark: UIColor(white: 0.055, alpha: 1))

    private init(light: UIColor, dark: UIColor) {
        self.init(uiColor: UIColor { $0.userInterfaceStyle == .dark ? dark : light })
    }
}
