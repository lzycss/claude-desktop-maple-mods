// 打印 Claude 桌面版主窗口的 CGWindowID（面积最大的那个普通窗口）
import Cocoa
let list = CGWindowListCopyWindowInfo([.optionAll, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
let wins = list.filter { ($0[kCGWindowOwnerName as String] as? String) == "Claude" && ($0[kCGWindowLayer as String] as? Int) == 0 }
func area(_ w: [String: Any]) -> CGFloat { let r = w[kCGWindowBounds as String] as? [String: CGFloat] ?? [:]; return (r["Width"] ?? 0) * (r["Height"] ?? 0) }
if let w = wins.max(by: { area($0) < area($1) }), let id = w[kCGWindowNumber as String] as? Int { print(id) } else { exit(1) }
