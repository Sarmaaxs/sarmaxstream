package com.sarmaxstream.app;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.KeyStore;
import java.util.Arrays;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class EncryptedMediaStore {
  private static final String ANDROID_KEYSTORE = "AndroidKeyStore";
  private static final String KEY_ALIAS = "sarmaxstream_vault_aes_key";
  private static final String TRANSFORMATION = "AES/GCM/NoPadding";
  private static final int GCM_IV_LENGTH = 12;
  private static final int GCM_TAG_BITS = 128;
  private static final int CHUNK_SIZE = 512 * 1024; // 512 KB chunks

  private EncryptedMediaStore() {
  }

  private static SecretKey getOrCreateKey() throws Exception {
    KeyStore keyStore = KeyStore.getInstance(ANDROID_KEYSTORE);
    keyStore.load(null);

    KeyStore.Entry entry = keyStore.getEntry(KEY_ALIAS, null);
    if (entry instanceof KeyStore.SecretKeyEntry) {
      return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
    }

    KeyGenerator keyGenerator = KeyGenerator.getInstance(
        KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE);
    KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
        KEY_ALIAS,
        KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build();

    keyGenerator.init(spec);
    return keyGenerator.generateKey();
  }

  static File getVaultFile(Context context, String fileId) {
    File vaultDir = new File(context.getFilesDir(), "vault");
    if (!vaultDir.exists()) {
      //noinspection ResultOfMethodCallIgnored
      vaultDir.mkdirs();
    }
    String safeName = fileId.replaceAll("[^a-zA-Z0-9._-]", "_");
    return new File(vaultDir, safeName + ".sxenc");
  }

  static boolean existsInVault(Context context, String fileId) {
    File f = getVaultFile(context, fileId);
    return f.exists() && f.length() > (4 + GCM_IV_LENGTH);
  }

  static void encryptFileToVault(Context context, String fileId, File plainFile) throws Exception {
    if (plainFile == null || !plainFile.exists()) {
      throw new IOException("Source media missing");
    }

    SecretKey key = getOrCreateKey();
    File outFile = getVaultFile(context, fileId);
    if (outFile.exists()) {
      //noinspection ResultOfMethodCallIgnored
      outFile.delete();
    }

    byte[] buf = new byte[CHUNK_SIZE];
    try (InputStream in = new FileInputStream(plainFile)) {
      int read;
      while ((read = in.read(buf)) != -1) {
        byte[] chunk = (read == buf.length) ? buf : Arrays.copyOf(buf, read);
        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.ENCRYPT_MODE, key);
        byte[] iv = cipher.getIV();
        byte[] cipherBytes = cipher.doFinal(chunk);

        boolean ok = NativeVaultBridge.appendEncryptedFrame(
            outFile.getAbsolutePath(), iv, cipherBytes);
        if (!ok) {
          throw new IOException("Native vault write failed");
        }
      }
    }
  }

  static byte[] decryptFromVault(Context context, String fileId) throws Exception {
    File inFile = getVaultFile(context, fileId);
    if (!inFile.exists()) {
      throw new IOException("Offline file not found");
    }

    SecretKey key = getOrCreateKey();
    ByteArrayOutputStream plainOut = new ByteArrayOutputStream();
    long offset = 0;
    long[] nextOffset = new long[1];

    while (true) {
      byte[] frame = NativeVaultBridge.readNextFrame(
          inFile.getAbsolutePath(), offset, nextOffset);
      if (frame == null) break;
      if (frame.length <= GCM_IV_LENGTH) {
        throw new IOException("Corrupt vault frame");
      }

      byte[] iv = Arrays.copyOfRange(frame, 0, GCM_IV_LENGTH);
      byte[] cipherBytes = Arrays.copyOfRange(frame, GCM_IV_LENGTH, frame.length);

      Cipher cipher = Cipher.getInstance(TRANSFORMATION);
      GCMParameterSpec spec = new GCMParameterSpec(GCM_TAG_BITS, iv);
      cipher.init(Cipher.DECRYPT_MODE, key, spec);
      plainOut.write(cipher.doFinal(cipherBytes));

      offset = nextOffset[0];
    }

    return plainOut.toByteArray();
  }
}