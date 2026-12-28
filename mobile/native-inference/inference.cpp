#include <atomic>
#include <jni.h>
#include <cstdio>
#include <algorithm>
#include <chrono>
#include <memory>
#include <mutex>
#include <string>
#include <vector>
#include "llama.h"

namespace {
using Clock = std::chrono::steady_clock;
std::unique_ptr<llama_model, decltype(&llama_model_free)> model(nullptr, llama_model_free);

std::mutex previewMutex;
std::string preview;

void publish(const std::string &value) {
    std::lock_guard<std::mutex> lock(previewMutex);
    preview = value;
}

std::atomic<bool> cancelled{false};

bool expired(void *user) {
    return cancelled.load() || Clock::now() >= *static_cast<Clock::time_point *>(user);
}

std::string readBytes(JNIEnv *env, jbyteArray bytes) {
    std::string text(env->GetArrayLength(bytes), '\0');
    env->GetByteArrayRegion(bytes, 0, text.size(), reinterpret_cast<jbyte *>(text.data()));
    return text;
}

std::string generate(const std::string &prompt, int limit, int threads, int budgetMs, int mode, int context, int thinking) {
    if (!model) return {};
    const auto *vocab = llama_model_get_vocab(model.get());
    std::vector<llama_token> tokens(context);
    const int count = llama_tokenize(vocab, prompt.data(), prompt.size(), tokens.data(), tokens.size(), false, true);
    // Reserve space for the action prefix, thinking delimiter and spoken answer.
    const int needed = count + limit + (mode == 3 ? thinking : 0) + 16;
    if (count <= 0 || needed > context) return {};
    const auto started = Clock::now();
    auto deadline = started + std::chrono::milliseconds(budgetMs);
    auto params = llama_context_default_params();
    params.n_ctx = std::max(512, needed);
    params.n_batch = std::max(count, 512);
    params.n_ubatch = 128;
    params.n_threads = params.n_threads_batch = threads;
    params.abort_callback = expired;
    params.abort_callback_data = &deadline;
    std::unique_ptr<llama_context, decltype(&llama_free)> ctx(llama_init_from_model(model.get(), params), llama_free);
    if (!ctx || llama_decode(ctx.get(), llama_batch_get_one(tokens.data(), count))) return {};
    std::unique_ptr<llama_sampler, decltype(&llama_sampler_free)> sampler(
        llama_sampler_chain_init(llama_sampler_chain_default_params()), llama_sampler_free);
    auto sampling = [&]() {
        llama_sampler_chain_add(sampler.get(), llama_sampler_init_penalties(llama_vocab_n_tokens(vocab), 96, 1.0f, 0.0f, 0.65f));
        llama_sampler_chain_add(sampler.get(), llama_sampler_init_top_k(20));
        llama_sampler_chain_add(sampler.get(), llama_sampler_init_top_p(0.8f, 1));
        llama_sampler_chain_add(sampler.get(), llama_sampler_init_temp(0.7f));
        llama_sampler_chain_add(sampler.get(), llama_sampler_init_dist(LLAMA_DEFAULT_SEED));
    };
    if (mode == 3) {
        // Keep deliberation in the KV cache only. Reserve time for the spoken response.
        sampling();
        const auto cutoff = started + std::chrono::seconds(std::max(6, thinking / 8));
        llama_token end;
        if (llama_tokenize(vocab, "</think>", 8, &end, 1, false, true) != 1) return {};
        for (int i = 0; i < thinking && !expired(&deadline) && Clock::now() < cutoff; ++i) {
            auto t = llama_sampler_sample(sampler.get(), ctx.get(), -1);
            if (t == end || llama_vocab_is_eog(vocab, t)) break;
            if (llama_decode(ctx.get(), llama_batch_get_one(&t, 1))) return {};
        }
        llama_token close[8];
        int n = llama_tokenize(vocab, "</think>\n\n", 10, close, 8, false, true);
        if (n <= 0 || llama_decode(ctx.get(), llama_batch_get_one(close, n))) return {};
        sampler.reset(llama_sampler_chain_init(llama_sampler_chain_default_params()));
    }
    const bool dialogue = mode == 1 || mode == 3;
    std::string result;
    if (dialogue || mode == 2) {
        // Constrain just the game action. No grammar scan over the vocabulary during speech.
        auto *constraint = llama_sampler_init_grammar(vocab, dialogue ? "root ::= [0-3]" : "root ::= [0-2]", "root");
        if (!constraint) return {};
        llama_sampler_chain_add(sampler.get(), constraint);
        llama_sampler_chain_add(sampler.get(), llama_sampler_init_greedy());
        auto action = llama_sampler_sample(sampler.get(), ctx.get(), -1);
        char number[4];
        if (llama_token_to_piece(vocab, action, number, sizeof(number), 0, false) != 1) return {};
        result.assign(number, 1);
        if (mode == 2) return result;
        result += "|";
        llama_token prefix[4];
        int n = llama_tokenize(vocab, result.data(), result.size(), prefix, 4, false, false);
        if (n <= 0 || llama_decode(ctx.get(), llama_batch_get_one(prefix, n))) return {};
        sampler.reset(llama_sampler_chain_init(llama_sampler_chain_default_params()));
        sampling();
    } else llama_sampler_chain_add(sampler.get(), llama_sampler_init_greedy());
    size_t sentenceEnd = 0;
    for (int i = 0; i < limit && !expired(&deadline); ++i) {
        auto token = llama_sampler_sample(sampler.get(), ctx.get(), -1);
        if (llama_vocab_is_eog(vocab, token)) return result;
        char piece[512];
        int size = llama_token_to_piece(vocab, token, piece, sizeof(piece), 0, false);
        if (size < 0) break;
        result.append(piece, size);
        if (dialogue) {
            if (result.find('<') != std::string::npos) break;
            publish(result);
            const std::string part(piece, size);
            if (part.find("。") != std::string::npos || part.find("？") != std::string::npos ||
                part.find("！") != std::string::npos || part.find_first_of("!?") != std::string::npos) {
                sentenceEnd = result.size();
                if (mode == 1 && Clock::now() - started >= std::chrono::seconds(14)) break;
            }
        }
        if (mode == 0 && (result.find_first_of("\n") != std::string::npos || result.find("。") != std::string::npos ||
            result.find("？") != std::string::npos || result.find("！") != std::string::npos)) break;
        if (llama_decode(ctx.get(), llama_batch_get_one(&token, 1))) break;
    }
    return dialogue ? result.substr(0, sentenceEnd) : result;
}
}

extern "C" JNIEXPORT jbyteArray JNICALL
Java_com_tianming_history_LocalInferencePlugin_previewBytes(JNIEnv *env, jclass) {
    std::lock_guard<std::mutex> lock(previewMutex);
    auto bytes = env->NewByteArray(preview.size());
    if (bytes) env->SetByteArrayRegion(bytes, 0, preview.size(), reinterpret_cast<const jbyte *>(preview.data()));
    return bytes;
}

extern "C" JNIEXPORT jboolean JNICALL
Java_com_tianming_history_LocalInferencePlugin_loadModel(JNIEnv *env, jclass, jbyteArray path, jlong offset) {
    if (!model) {
#ifndef __ANDROID__
        ggml_backend_load_all();
#endif
        llama_backend_init();
        auto params = llama_model_default_params();
        params.n_gpu_layers = 0;
        params.load_mode = LLAMA_LOAD_MODE_MMAP;
        std::unique_ptr<FILE, decltype(&fclose)> apk(fopen(readBytes(env, path).c_str(), "rb"), fclose);
        if (!apk || offset < 0 || offset % 32 || fseeko(apk.get(), offset, SEEK_SET)) return false;
        model.reset(llama_model_load_from_file_ptr(apk.get(), params));
    }
    return model != nullptr;
}

extern "C" JNIEXPORT jbyteArray JNICALL
Java_com_tianming_history_LocalInferencePlugin_generate(JNIEnv *env, jclass, jbyteArray prompt, jint limit, jint threads, jint budget, jint mode, jint context, jint thinking) {
    publish({});
    const auto output = generate(readBytes(env, prompt), std::clamp<int>(limit, 1, 384),
                                 std::clamp<int>(threads, 1, 4), std::clamp<int>(budget, 500, 180000), mode,
                                 std::clamp<int>(context, 768, 4096), std::clamp<int>(thinking, 0, 256));
    publish({});
    auto bytes = env->NewByteArray(output.size());
    if (bytes) env->SetByteArrayRegion(bytes, 0, output.size(), reinterpret_cast<const jbyte *>(output.data()));
    return bytes;
}

extern "C" JNIEXPORT void JNICALL
Java_com_tianming_history_LocalInferencePlugin_unload(JNIEnv *, jclass) {
    if (model) {
        model.reset();
        llama_backend_free();
    }
}

extern "C" JNIEXPORT void JNICALL
Java_com_tianming_history_LocalInferencePlugin_setCancelled(JNIEnv *, jclass, jboolean value) {
    cancelled.store(value == JNI_TRUE);
}
