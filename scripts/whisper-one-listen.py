"""python3 scripts/whisper-one-listen.py <whisper.cpp source>. Two additions to whisper.cpp.

For every piece of sound whisper works out what was heard twice: once to find the language, and the very same once more
to write it down. The second time takes the first one's result. It is the same numbers, so the same words, in about half
the time.

And whisper finds one language for the whole piece, so in a meeting that changes its language the words of the other one
are lost. whisper_ask_languages asks for the language of each part as well, from the same hearing: the decoder is asked
once, for all parts together, and may look only at the moments of each. That takes about as long as one more syllable."""
import pathlib,sys
root=pathlib.Path(sys.argv[1])
def patch(name,changes):
    f=root/name;s=f.read_text(encoding='utf-8') # Windows would guess another one.
    for old,new in changes:
        assert s.count(old)==1,(name,s.count(old),old);s=s.replace(old,new)
    f.write_text(s,encoding='utf-8',newline='\n')
patch('src/whisper.cpp',[
 ("    // auto-detect language if not specified\n","    bool som_heard = false;\n    // auto-detect language if not specified\n"),
 ("        state->lang_id = lang_id;\n        params.language = whisper_lang_str(lang_id);\n",
  "        state->lang_id = lang_id;\n        som_heard = params.audio_ctx == 0 || params.audio_ctx == whisper_n_audio_ctx(ctx);\n        params.language = whisper_lang_str(lang_id);\n"
  "        if (som_heard && !whisper_answer_languages(*ctx, *state, params.n_threads)) {\n            WHISPER_LOG_ERROR(\"%s: failed to find the language of each part\\n\", __func__);\n            return -3;\n        }\n"),
 ("        if (!whisper_encode_internal(*ctx, *state, seek, params.n_threads, params.abort_callback, params.abort_callback_user_data)) {\n",
  "        if (som_heard && seek == 0) {\n            som_heard = false;\n        } else if (!whisper_encode_internal(*ctx, *state, seek, params.n_threads, params.abort_callback, params.abort_callback_user_data)) {\n"),
 # What each part may look at, only while that question is asked.
 ("    int32_t exp_n_audio_ctx = 0; // 0 - use default\n",
  "    int32_t exp_n_audio_ctx = 0; // 0 - use default\n\n    std::vector<std::pair<int, int>> som_parts;    // the parts to ask about: from and to, in steps of 20 ms\n    std::vector<std::vector<float>>  som_languages; // and how likely each language is in each\n    bool som_asking = false;\n"),
 ("    struct ggml_tensor * KQ_mask_f16 = ggml_cast(ctx0, KQ_mask, GGML_TYPE_F16);\n",
  "    struct ggml_tensor * KQ_mask_f16 = ggml_cast(ctx0, KQ_mask, GGML_TYPE_F16);\n\n    struct ggml_tensor * som_mask_f16 = nullptr;\n    if (wstate.som_asking && !worst_case) {\n        struct ggml_tensor * som_mask = ggml_new_tensor_3d(ctx0, GGML_TYPE_F32, n_audio_ctx, n_tokens, 1);\n        ggml_set_name(som_mask, \"som_mask\");\n        ggml_set_input(som_mask);\n        som_mask_f16 = ggml_cast(ctx0, som_mask, GGML_TYPE_F16);\n    }\n"),
 ("                cur = ggml_flash_attn_ext(ctx0, Q, Kcross, Vcross, nullptr, KQscale, 0.0f, 0.0f);\n","                cur = ggml_flash_attn_ext(ctx0, Q, Kcross, Vcross, som_mask_f16, KQscale, 0.0f, 0.0f);\n"),
 ("                struct ggml_tensor * KQ_soft_max = ggml_soft_max_ext(ctx0, KQ, nullptr, KQscale, 0.0f);\n\n                // [EXPERIMENTAL]","                struct ggml_tensor * KQ_soft_max = ggml_soft_max_ext(ctx0, KQ, som_mask_f16, KQscale, 0.0f);\n\n                // [EXPERIMENTAL]"),
 ("        logits = ggml_graph_node(gf, -1);\n\n        if (!ggml_graph_compute_helper(sched, gf, n_threads)) {\n            return false;\n        }\n    }\n\n    logits_out.resize(n_tokens*n_vocab);\n",
  "        if (struct ggml_tensor * som_mask = wstate.som_asking ? ggml_graph_get_tensor(gf, \"som_mask\") : nullptr) {\n            const int n_audio_ctx = som_mask->ne[0];\n            std::vector<float> data(ggml_nelements(som_mask), -INFINITY);\n            for (int j = 0; j < n_tokens; ++j) {\n                const auto & part = wstate.som_parts[batch.seq_id[j][0]];\n                for (int i = part.first; i < part.second; ++i) {\n                    data[(size_t) j*n_audio_ctx + i] = 0.0f;\n                }\n            }\n            ggml_backend_tensor_set(som_mask, data.data(), 0, data.size()*sizeof(float));\n        }\n\n"
  "        logits = ggml_graph_node(gf, -1);\n\n        if (!ggml_graph_compute_helper(sched, gf, n_threads)) {\n            return false;\n        }\n    }\n\n    logits_out.resize(n_tokens*n_vocab);\n"),
 ("int whisper_lang_auto_detect_with_state(\n","""// The first word that the decoder would write is the language. One question for each part, all in one batch.
static bool whisper_answer_languages(whisper_context & ctx, whisper_state & state, int n_threads) {
    state.som_languages.clear();
    const int n = state.som_parts.size();
    if (n == 0) {
        return true;
    }
    whisper_batch_prep_legacy(state.batch, nullptr, n, 0, 0);
    for (int i = 0; i < n; ++i) {
        state.batch.token [i]    = whisper_token_sot(&ctx);
        state.batch.pos   [i]    = 0;
        state.batch.seq_id[i][0] = i;
        state.batch.logits[i]    = 1;
    }
    whisper_kv_cache_clear(state.kv_self);
    state.som_asking = true;
    const bool ok = whisper_decode_internal(ctx, state, state.batch, n_threads, false, nullptr, nullptr);
    state.som_asking = false;
    whisper_kv_cache_clear(state.kv_self);
    if (!ok) {
        return false;
    }
    for (int i = 0; i < n; ++i) {
        const float * logits = state.logits.data() + (size_t) i*ctx.vocab.n_vocab;
        std::vector<float> p(whisper_lang_max_id() + 1, 0.0f);
        double top = -INFINITY, sum = 0.0;
        for (const auto & kv : g_lang) {
            top = std::max(top, (double) logits[whisper_token_lang(&ctx, kv.second.first)]);
        }
        for (const auto & kv : g_lang) {
            sum += p[kv.second.first] = exp(logits[whisper_token_lang(&ctx, kv.second.first)] - top);
        }
        for (auto & x : p) {
            x /= sum;
        }
        state.som_languages.push_back(std::move(p));
    }
    return true;
}

int whisper_ask_languages(struct whisper_context * ctx, const int * parts, int n) {
    auto & state = *ctx->state;
    state.som_parts.clear();
    state.som_languages.clear();
    for (int i = 0; i < n && i < WHISPER_MAX_PARTS; ++i) {
        const int from = parts[2*i], to = std::min(parts[2*i + 1], ctx->model.hparams.n_audio_ctx);
        if (from < 0 || to <= from) {
            state.som_parts.clear();
            return -1;
        }
        state.som_parts.emplace_back(from, to);
    }
    return state.som_parts.size();
}

float whisper_part_language(struct whisper_context * ctx, int part, int lang_id) {
    const auto & said = ctx->state->som_languages;
    return part >= 0 && part < (int) said.size() && lang_id >= 0 && lang_id < (int) said[part].size() ? said[part][lang_id] : -1.0f;
}

int whisper_lang_auto_detect_with_state(
"""),
])
patch('include/whisper.h',[("    // Number of generated text segments\n","""    // Before whisper_full with language "auto": parts of up to 30 seconds of sound, each from and to in steps of 20 ms.
    // Returns how many will be asked about, or -1. They hold until the next call; n = 0 asks about none.
    #define WHISPER_MAX_PARTS 64
    WHISPER_API int   whisper_ask_languages(struct whisper_context * ctx, const int * parts, int n);
    // After it: how likely that language is in that part, or -1 when it was not found out.
    WHISPER_API float whisper_part_language(struct whisper_context * ctx, int part, int lang_id);

    // Number of generated text segments
""")])
