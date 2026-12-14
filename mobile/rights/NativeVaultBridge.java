package com.sarmaxstream.app;

final class NativeVaultBridge {
  static {
    System.loadLibrary("sxvault");
  }

  private NativeVaultBridge() {
  }

  static native boolean appendEncryptedFrame(String outPath, byte[] iv, byte[] ciphertext);

  static native byte[] readNextFrame(String inPath, long offset, long[] outNextOffset);
}