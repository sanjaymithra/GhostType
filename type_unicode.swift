import Foundation
import CoreGraphics

// Disable I/O buffering for instantaneous interactive communication
setvbuf(stdin, nil, _IONBF, 0)
setvbuf(stdout, nil, _IONBF, 0)

let source = CGEventSource(stateID: .combinedSessionState)

while let line = readLine() {
    let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.isEmpty { continue }
    if trimmed == "PING" {
        print("PONG")
        fflush(stdout)
        continue
    }
    if trimmed == "EXIT" {
        break
    }
    
    // Command format: B64:<base64_encoded_utf8_string>
    if trimmed.hasPrefix("B64:") {
        let b64Str = String(trimmed.dropFirst(4))
        guard let data = Data(base64Encoded: b64Str),
              let text = String(data: data, encoding: .utf8) else {
            print("ERR")
            fflush(stdout)
            continue
        }
        
        for char in text {
            if char == "\n" {
                // Shift + Enter keycode simulation (Return keycode is 36)
                let returnKey: CGKeyCode = 36
                if let eventDown = CGEvent(keyboardEventSource: source, virtualKey: returnKey, keyDown: true),
                   let eventUp = CGEvent(keyboardEventSource: source, virtualKey: returnKey, keyDown: false) {
                    eventDown.flags = .maskShift
                    eventUp.flags = .maskShift
                    eventDown.post(tap: .cghidEventTap)
                    eventUp.post(tap: .cghidEventTap)
                }
            } else {
                let utf16 = Array(String(char).utf16)
                if let eventDown = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: true),
                   let eventUp = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: false) {
                    eventDown.flags = []
                    eventDown.keyboardSetUnicodeString(stringLength: utf16.count, unicodeString: utf16)
                    eventDown.post(tap: .cghidEventTap)
                    eventUp.flags = []
                    eventUp.keyboardSetUnicodeString(stringLength: utf16.count, unicodeString: utf16)
                    eventUp.post(tap: .cghidEventTap)
                }
            }
        }
        print("ACK")
        fflush(stdout)
    }
}
