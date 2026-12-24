import Foundation
import Capacitor
import Vision
import ImageIO

/// Local OCR of a bounded bitmap of selected ink, independent of the PDF/document.
/// Apple Vision works on-device. Accuracy varies with handwriting and language.
@objc(HandwritingNative)
public class HandwritingNative: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "HandwritingNative"
    public let jsName = "HandwritingNative"
    public let pluginMethods: [CAPPluginMethod] = [
        .init(name: "status", returnType: CAPPluginReturnPromise),
        .init(name: "installModel", returnType: CAPPluginReturnPromise),
        .init(name: "recognizeImage", returnType: CAPPluginReturnPromise)
    ]
    private let work = DispatchQueue(label: "notebooks.handwriting.vision", qos: .userInitiated)

    private func makeRequest(_ language: String) throws -> VNRecognizeTextRequest? {
        guard language.range(of: "^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$", options: .regularExpression) != nil else { return nil }
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = true
        let supported = try request.supportedRecognitionLanguages()
        guard let selected = supported.first(where: { $0.lowercased() == language.lowercased() })
            ?? supported.first(where: { $0.split(separator: "-").first?.lowercased() == language.split(separator: "-").first?.lowercased() }) else { return nil }
        request.recognitionLanguages = [selected]
        return request
    }

    @objc public func status(_ call: CAPPluginCall) {
        let language = call.getString("language") ?? "en-US"
        work.async {
            let available: Bool
            do { available = try self.makeRequest(language) != nil } catch { available = false }
            call.resolve(["available": available, "ready": available, "requiresDownload": false, "engine": "ios-vision"])
        }
    }

    @objc public func installModel(_ call: CAPPluginCall) { status(call) }

    @objc public func recognizeImage(_ call: CAPPluginCall) {
        guard let base64 = call.getString("png"), !base64.isEmpty, base64.count <= 4 * 1024 * 1024,
            let bytes = Data(base64Encoded: base64), bytes.count <= 3 * 1024 * 1024,
            bytes.starts(with: [137, 80, 78, 71, 13, 10, 26, 10]) else {
            call.reject("Invalid or oversized handwriting selection"); return
        }
        let language = call.getString("language") ?? "en-US"
        work.async {
            autoreleasepool {
                guard let source = CGImageSourceCreateWithData(bytes as CFData, nil),
                    let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
                    let width = properties[kCGImagePropertyPixelWidth] as? Int,
                    let height = properties[kCGImagePropertyPixelHeight] as? Int,
                    width > 0, height > 0, width <= 1600, height <= 1600,
                    let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
                    call.reject("Invalid or oversized handwriting image"); return
                }
                do {
                    guard let request = try self.makeRequest(language) else {
                        call.reject("This handwriting language is not available on this device"); return
                    }
                    let handler = VNImageRequestHandler(cgImage: image, orientation: .up, options: [:])
                    try handler.perform([request])
                    let observations = request.results ?? []
                    // Vision uses a bottom-left origin. Group neighboring fragments of the
                    // same line before sorting left-to-right to preserve the reading order.
                    let sorted = observations.sorted { $0.boundingBox.midY > $1.boundingBox.midY }
                    var lines: [[VNRecognizedTextObservation]] = []
                    for item in sorted {
                        if let first = lines.last?.first,
                            abs(item.boundingBox.midY - first.boundingBox.midY) < min(item.boundingBox.height, first.boundingBox.height) * 0.45 {
                            lines[lines.count - 1].append(item)
                        } else { lines.append([item]) }
                    }
                    let text = lines.map { line in
                        line.sorted { $0.boundingBox.minX < $1.boundingBox.minX }
                            .compactMap { $0.topCandidates(1).first?.string }
                            .joined(separator: " ")
                    }.filter { !$0.isEmpty }.joined(separator: "\n")
                    let confidences = observations.compactMap { $0.topCandidates(1).first?.confidence }
                    let confidence = confidences.min() ?? 0
                    call.resolve(["candidates": text.isEmpty ? [] : [text], "confidence": confidence])
                } catch { call.reject("Local OCR could not recognize this selection") }
            }
        }
    }
}
