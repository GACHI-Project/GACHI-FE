import CoreGraphics
import ExpoModulesCore
import Foundation
import ImageIO
import UniformTypeIdentifiers

public class GachiPdfPreviewModule: Module {
  public func definition() -> ModuleDefinition {
    Name("GachiPdfPreview")

    AsyncFunction("renderFirstPage") { (fileUri: String) -> String? in
      renderFirstPage(fileUri)
    }
  }
}

private func renderFirstPage(_ fileUri: String) -> String? {
  guard let url = URL(string: fileUri), url.isFileURL,
    let document = CGPDFDocument(url as CFURL), let page = document.page(at: 1)
  else {
    return nil
  }

  let bounds = page.getBoxRect(.cropBox)
  let rotated = page.rotationAngle % 180 != 0
  let pageWidth = rotated ? bounds.height : bounds.width
  let pageHeight = rotated ? bounds.width : bounds.height
  guard pageWidth.isFinite, pageWidth > 0, pageHeight.isFinite, pageHeight > 0 else {
    return nil
  }

  let longestEdge = max(pageWidth, pageHeight)
  let width = max(1, Int(ceil(pageWidth / longestEdge * 1024)))
  let height = max(1, Int(ceil(pageHeight / longestEdge * 1024)))
  guard let context = CGContext(
    data: nil,
    width: width,
    height: height,
    bitsPerComponent: 8,
    bytesPerRow: 0,
    space: CGColorSpaceCreateDeviceRGB(),
    bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
  ) else {
    return nil
  }

  let rect = CGRect(x: 0, y: 0, width: width, height: height)
  context.setFillColor(red: 1, green: 1, blue: 1, alpha: 1)
  context.fill(rect)
  context.concatenate(page.getDrawingTransform(.cropBox, rect: rect, rotate: 0, preserveAspectRatio: true))
  context.drawPDFPage(page)

  let output = NSMutableData()
  guard let image = context.makeImage(),
    let destination = CGImageDestinationCreateWithData(output, UTType.jpeg.identifier as CFString, 1, nil)
  else {
    return nil
  }

  let options = [kCGImageDestinationLossyCompressionQuality: 0.85] as CFDictionary
  CGImageDestinationAddImage(destination, image, options)
  guard CGImageDestinationFinalize(destination) else { return nil }
  return "data:image/jpeg;base64,\(output.base64EncodedString())"
}
