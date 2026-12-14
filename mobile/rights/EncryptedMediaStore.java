package com.sarmaxstream.app;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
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
    return f.exists() && f.length() > GCM_IV_LENGTH;
  }

  static void encryptToVault(Context context, String fileId, byte[] plainBytes) throws Exception {
    SecretKey key = getOrCreateKey();
    Cipher cipher = Cipher.getInstance(TRANSFORMATION);
    cipher.init(Cipher.ENCRYPT_MODE, key);

    byte[] iv = cipher.getIV();
    byte[] cipherBytes = cipher.doFinal(plainBytes);

    File outFile = getVaultFile(context, fileId);
    try (OutputStream out = new FileOutputStream(outFile)) {
      out.write(iv);
      out.write(cipherBytes);
      out.flush();
    }
  }

  static byte[] decryptFromVault(Context context, String fileId) throws Exception {
    File inFile = getVaultFile(context, fileId);
    if (!inFile.exists()) {
      throw new IOException("Encrypted file not found");
    }

    byte[] allBytes = readAllBytes(inFile);
    if (allBytes.length <= GCM_IV_LENGTH) {
      throw new IOException("Corrupt encrypted file");
    }

    byte[] iv = Arrays.copyOfRange(allBytes, 0, GCM_IV_LENGTH);
    byte[] cipherBytes = Arrays.copyOfRange(allBytes, GCM_IV_LENGTH, allBytes.length);

    SecretKey key = getOrCreateKey();
    Cipher cipher = Cipher.getInstance(TRANSFORMATION);
    GCMParameterSpec spec = new GCMParameterSpec(GCM_TAG_BITS, iv);
    cipher.init(Cipher.DECRYPT_MODE, key, spec);

    return cipher.doFinal(cipherBytes);
  }

  private static byte[] readAllBytes(File file) throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    byte[] buf = new byte[65536];
    try (InputStream in = new FileInputStream(file)) {
      int read;
      while ((read = in.read(buf)) != -1) {
        out.write(buf, 0, read);
      }
    }
    return out.toByteArray();
  }
}