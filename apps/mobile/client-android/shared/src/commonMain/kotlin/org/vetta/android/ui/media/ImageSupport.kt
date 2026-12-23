package org.vetta.android.ui.media

import androidx.compose.ui.graphics.ImageBitmap

expect fun imageBitmapFromBytes(bytes: ByteArray): ImageBitmap?

/** An image from ARGB pixels, not premultiplied, row by row. */
expect fun imageBitmapFromPixels(pixels: IntArray, width: Int, height: Int): ImageBitmap
