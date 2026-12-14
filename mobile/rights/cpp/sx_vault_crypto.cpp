#include <jni.h>
#include <android/log.h>
#include <sys/types.h>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

#define SX_TAG "SxVaultNative"
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, SX_TAG, __VA_ARGS__)

namespace {

inline void secure_wipe(void* ptr, size_t len) {
    if (!ptr || len == 0) return;
    volatile unsigned char* p = static_cast<volatile unsigned char*>(ptr);
    while (len--) {
        *p++ = 0U;
    }
}

std::string jstring_to_utf8(JNIEnv* env, jstring jstr) {
    if (!jstr) return {};
    const char* chars = env->GetStringUTFChars(jstr, nullptr);
    if (!chars) return {};
    std::string out(chars);
    env->ReleaseStringUTFChars(jstr, chars);
    return out;
}

} // namespace

extern "C" {

JNIEXPORT jboolean JNICALL
Java_com_sarmaxstream_app_NativeVaultBridge_appendEncryptedFrame(
        JNIEnv* env,
        jclass,
        jstring jOutPath,
        jbyteArray jIv,
        jbyteArray jCiphertext) {
    if (!jOutPath || !jIv || !jCiphertext) return JNI_FALSE;

    const jsize ivLen = env->GetArrayLength(jIv);
    const jsize ctLen = env->GetArrayLength(jCiphertext);
    if (ivLen != 12 || ctLen <= 0 || ctLen > (64 * 1024 * 1024)) {
        return JNI_FALSE;
    }

    std::string outPath = jstring_to_utf8(env, jOutPath);
    if (outPath.empty()) return JNI_FALSE;

    std::vector<jbyte> ivBuf(static_cast<size_t>(ivLen));
    std::vector<jbyte> ctBuf(static_cast<size_t>(ctLen));
    env->GetByteArrayRegion(jIv, 0, ivLen, ivBuf.data());
    env->GetByteArrayRegion(jCiphertext, 0, ctLen, ctBuf.data());

    FILE* fp = std::fopen(outPath.c_str(), "ab");
    if (!fp) {
        LOGE("Failed opening vault file: %s", outPath.c_str());
        secure_wipe(ivBuf.data(), ivBuf.size());
        secure_wipe(ctBuf.data(), ctBuf.size());
        return JNI_FALSE;
    }

    const uint32_t payloadLen = static_cast<uint32_t>(ivLen) + static_cast<uint32_t>(ctLen);
    bool ok = (std::fwrite(&payloadLen, sizeof(payloadLen), 1, fp) == 1) &&
              (std::fwrite(ivBuf.data(), 1, static_cast<size_t>(ivLen), fp) == static_cast<size_t>(ivLen)) &&
              (std::fwrite(ctBuf.data(), 1, static_cast<size_t>(ctLen), fp) == static_cast<size_t>(ctLen));

    std::fflush(fp);
    std::fclose(fp);

    secure_wipe(ivBuf.data(), ivBuf.size());
    secure_wipe(ctBuf.data(), ctBuf.size());
    return ok ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jbyteArray JNICALL
Java_com_sarmaxstream_app_NativeVaultBridge_readNextFrame(
        JNIEnv* env,
        jclass,
        jstring jInPath,
        jlong jOffset,
        jlongArray jOutNextOffset) {
    if (!jInPath || jOffset < 0) return nullptr;

    std::string inPath = jstring_to_utf8(env, jInPath);
    if (inPath.empty()) return nullptr;

    FILE* fp = std::fopen(inPath.c_str(), "rb");
    if (!fp) return nullptr;

    if (fseeko(fp, static_cast<off_t>(jOffset), SEEK_SET) != 0) {
        std::fclose(fp);
        return nullptr;
    }

    uint32_t payloadLen = 0;
    if (std::fread(&payloadLen, sizeof(payloadLen), 1, fp) != 1) {
        std::fclose(fp);
        return nullptr;
    }

    if (payloadLen <= 12 || payloadLen > (64U * 1024U * 1024U)) {
        std::fclose(fp);
        return nullptr;
    }

    std::vector<jbyte> frame(payloadLen);
    if (std::fread(frame.data(), 1, payloadLen, fp) != payloadLen) {
        std::fclose(fp);
        secure_wipe(frame.data(), frame.size());
        return nullptr;
    }

    const jlong nextOffset = jOffset + static_cast<jlong>(sizeof(payloadLen)) + static_cast<jlong>(payloadLen);
    std::fclose(fp);

    if (jOutNextOffset && env->GetArrayLength(jOutNextOffset) >= 1) {
        jlong tmp = nextOffset;
        env->SetLongArrayRegion(jOutNextOffset, 0, 1, &tmp);
    }

    jbyteArray out = env->NewByteArray(static_cast<jsize>(payloadLen));
    if (out) {
        env->SetByteArrayRegion(out, 0, static_cast<jsize>(payloadLen), frame.data());
    }
    secure_wipe(frame.data(), frame.size());
    return out;
}

} // extern "C"
