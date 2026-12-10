package expo.modules.gachipdfpreview

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.math.ceil

private const val MAX_PREVIEW_EDGE = 1024

class GachiPdfPreviewModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("GachiPdfPreview")

    AsyncFunction("renderFirstPage") { fileUri: String ->
      renderFirstPage(fileUri)
    }
  }

  private fun renderFirstPage(fileUri: String): String? {
    val uri = Uri.parse(fileUri)
    if (uri.scheme != "file") return null
    val path = uri.path ?: return null
    val descriptor = ParcelFileDescriptor.open(File(path), ParcelFileDescriptor.MODE_READ_ONLY)
    val renderer = try {
      PdfRenderer(descriptor)
    } catch (error: Exception) {
      descriptor.close()
      throw error
    }

    renderer.use {
      if (renderer.pageCount == 0) return null
      renderer.openPage(0).use { page ->
        if (page.width <= 0 || page.height <= 0) return null

        val longestEdge = maxOf(page.width, page.height).toDouble()
        val scale = (MAX_PREVIEW_EDGE / longestEdge).toFloat()
        val width = ceil(page.width / longestEdge * MAX_PREVIEW_EDGE).toInt()
        val height = ceil(page.height / longestEdge * MAX_PREVIEW_EDGE).toInt()
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        try {
          bitmap.eraseColor(Color.WHITE)
          val pageTransform = Matrix().apply { setScale(scale, scale) }
          page.render(bitmap, null, pageTransform, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
          val output = ByteArrayOutputStream()
          if (!bitmap.compress(Bitmap.CompressFormat.JPEG, 85, output)) return null

          val encoded = Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP)
          return "data:image/jpeg;base64,$encoded"
        } finally {
          bitmap.recycle()
        }
      }
    }
  }
}
