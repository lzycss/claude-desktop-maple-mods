import Cocoa
let list = CGWindowListCopyWindowInfo([.optionAll, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
for w in list where (w[kCGWindowOwnerName as String] as? String) == "Claude" && (w[kCGWindowLayer as String] as? Int) == 0 {
  print(w[kCGWindowName as String] as? String ?? "")
}
