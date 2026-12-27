#include <jni.h>
#include <algorithm>
#include <chrono>
#include <memory>
#include <string>
#include <vector>
#include "llama.h"

namespace {
using Clock = std::chrono::steady_clock;
std::unique_ptr<llama_model, decltype(&llama_model_free)> model(nullptr, llama_model_free);

bool expired(void *user) {
    return Clock::now() >= *static_cast<Clock::time_point *>(user);
}

std::string readBytes(JNIEnv *env, jbyteArray bytes) {
    std::string text(env->GetArrayLength(bytes), '\0');
    env->GetByteArrayRegion(bytes, 0, text.size(), reinterpret_cast<jbyte *>(text.data()));
    return text;
}

std::string generate(const std::string &prompt, int limit, int threads, int budgetMs, int mode) {
    if (!model) return {};
    const auto *vocab = llama_model_get_vocab(model.get());
    std::vector<llama_token> tokens(3072);
    const int count = llama_tokenize(vocab, prompt.data(), prompt.size(), tokens.data(), tokens.size(), false, true);
    if (count <= 0) return {};
    auto deadline = Clock::now() + std::chrono::milliseconds(budgetMs);
    auto params = llama_context_default_params();
    params.n_ctx = std::max(512, count + limit + (mode == 1 ? 528 : 0));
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
        llama_sampler_chain_add(sampler.get(), llama_sampler_init_penalties(96, 1.08f, 0.04f, 0.0f));
        llama_sampler_chain_add(sampler.get(), llama_sampler_init_top_k(20));
        llama_sampler_chain_add(sampler.get(), llama_sampler_init_top_p(0.95f, 1));
        llama_sampler_chain_add(sampler.get(), llama_sampler_init_temp(0.65f));
        llama_sampler_chain_add(sampler.get(), llama_sampler_init_dist(LLAMA_DEFAULT_SEED));
    };
    if (mode == 1) {
        // Keep deliberation in the KV cache only. Reserve time for the spoken response.
        sampling();
        const auto cutoff = deadline - std::chrono::milliseconds(budgetMs / 2);
        llama_token end;
        if (llama_tokenize(vocab, "</think>", 8, &end, 1, false, true) != 1) return {};
        for (int i = 0; i < 512 && Clock::now() < cutoff; ++i) {
            auto t = llama_sampler_sample(sampler.get(), ctx.get(), -1);
            if (t == end || llama_vocab_is_eog(vocab, t)) break;
            if (llama_decode(ctx.get(), llama_batch_get_one(&t, 1))) return {};
        }
        llama_token close[8];
        int n = llama_tokenize(vocab, "</think>\n\n", 10, close, 8, false, true);
        if (n <= 0 || llama_decode(ctx.get(), llama_batch_get_one(close, n))) return {};
        sampler.reset(llama_sampler_chain_init(llama_sampler_chain_default_params()));
    }
    const char *grammar = mode == 1 ? "root ::= [0-3] \"|\" [^\\n<>]+" :
                          mode == 2 ? "root ::= [0-2]" : nullptr;
    if (grammar) {
        auto *constraint = llama_sampler_init_grammar(vocab, grammar, "root");
        if (!constraint) return {};
        llama_sampler_chain_add(sampler.get(), constraint);
    }
    if (mode == 1) sampling();
    else llama_sampler_chain_add(sampler.get(), llama_sampler_init_greedy());
    std::string result;
    for (int i = 0; i < limit && !expired(&deadline); ++i) {
        auto token = llama_sampler_sample(sampler.get(), ctx.get(), -1);
        if (llama_vocab_is_eog(vocab, token)) break;
        char piece[256];
        int size = llama_token_to_piece(vocab, token, piece, sizeof(piece), 0, false);
        if (size < 0) break;
        result.append(piece, size);
        if (mode == 2 && !result.empty()) break;
        if (mode == 0 && (result.find_first_of("\n") != std::string::npos || result.find("。") != std::string::npos ||
            result.find("？") != std::string::npos || result.find("！") != std::string::npos)) break;
        if (llama_decode(ctx.get(), llama_batch_get_one(&token, 1))) break;
    }
    return result;
}
}

extern "C" JNIEXPORT jboolean JNICALL
Java_com_tianming_history_LocalInferencePlugin_loadModel(JNIEnv *env, jclass, jbyteArray path) {
    if (!model) {
        llama_backend_init();
        auto params = llama_model_default_params();
        params.n_gpu_layers = 0;
        params.use_mmap = true;
        model.reset(llama_model_load_from_file(readBytes(env, path).c_str(), params));
    }
    return model != nullptr;
}

extern "C" JNIEXPORT jbyteArray JNICALL
Java_com_tianming_history_LocalInferencePlugin_generate(JNIEnv *env, jclass, jbyteArray prompt, jint limit, jint threads, jint budget, jint mode) {
    const auto output = generate(readBytes(env, prompt), std::clamp<int>(limit, 1, 384),
                                 std::clamp<int>(threads, 1, 4), std::clamp<int>(budget, 500, 180000), mode);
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
