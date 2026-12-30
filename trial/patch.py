import pathlib,sys
r=pathlib.Path(sys.argv[1]);f=r/'src/whisper.cpp';s=f.read_text()
def sub(old,new,n=1):
    global s
    assert s.count(old)==n,(s.count(old),old);s=s.replace(old,new)
sub("    int32_t exp_n_audio_ctx = 0; // 0 - use default\n","    int32_t exp_n_audio_ctx = 0; // 0 - use default\n    int32_t som_from = 0, som_n = 0; // the part of what was heard that the decoder may look at, in 20 ms steps\n")
sub("    const int n_audio_ctx_pad = GGML_PAD(n_audio_ctx, 256);\n\n    const int32_t n_kv ","    const int n_audio_ctx_pad = GGML_PAD(n_audio_ctx, 256);\n    const int som_from = !worst_case && wstate.som_n > 0 ? wstate.som_from : 0, som_n = !worst_case && wstate.som_n > 0 ? wstate.som_n : n_audio_ctx;\n\n    const int32_t n_kv ")
sub("                            n_state_head, n_audio_ctx, n_head,\n","                            n_state_head, som_n, n_head,\n",3)
for x in 'kv':
    sub("                            ggml_element_size(wstate.kv_cross.%s)*n_state*n_audio_ctx_pad*il);"%x,"                            ggml_element_size(wstate.kv_cross.%s)*n_state*(n_audio_ctx_pad*il + som_from));"%x)
sub("                            ggml_element_size(wstate.kv_cross.k)*n_state*n_audio_ctx*il);","                            ggml_element_size(wstate.kv_cross.k)*n_state*(n_audio_ctx*il + som_from));")
sub("                            n_audio_ctx, n_state_head, n_head,\n","                            som_n, n_state_head, n_head,\n")
sub("                            n_audio_ctx*ggml_element_size(wstate.kv_cross.v)*n_state*il);","                            ggml_element_size(wstate.kv_cross.v)*(n_audio_ctx*n_state*il + som_from));")
sub("int whisper_lang_auto_detect(\n","""void whisper_som_range(struct whisper_context * ctx, int from, int n) { ctx->state->som_from = from; ctx->state->som_n = n; }

int whisper_som_probs(struct whisper_context * ctx, int from, int n, int n_threads, float * probs) {
    auto * state = ctx->state; const int f0 = state->som_from, n0 = state->som_n; state->som_from = from; state->som_n = n;
    const std::vector<whisper_token> prompt = { whisper_token_sot(ctx) };
    whisper_batch_prep_legacy(state->batch, prompt.data(), prompt.size(), 0, 0);
    whisper_kv_cache_seq_rm(state->kv_self, 0, 0, -1);
    const bool ok = whisper_decode_internal(*ctx, *state, state->batch, n_threads, false, nullptr, nullptr);
    state->som_from = f0; state->som_n = n0; if (!ok) return -1;
    double top = -1e30, sum = 0;
    for (const auto & kv : g_lang) top = std::max(top, (double) state->logits[whisper_token_lang(ctx, kv.second.first)]);
    for (const auto & kv : g_lang) { const double p = exp(state->logits[whisper_token_lang(ctx, kv.second.first)] - top); probs[kv.second.first] = p; sum += p; }
    for (const auto & kv : g_lang) probs[kv.second.first] /= sum;
    return 0;
}

int whisper_lang_auto_detect(
""")
# trial: whisper_full can go on from what is already heard
sub("    bool som_heard = false;\n","    bool som_heard = getenv(\"SOM_KEEP\") && getenv(\"SOM_KEEP\")[0] == '1';\n")
sub("        // if only 100ms left, then stop\n        if (seek + delta_min >= seek_end) {","        if (getenv(\"SOM_KEEP\") && getenv(\"SOM_KEEP\")[0] == '1' && seek > seek_start) {\n            break;\n        }\n        // if only 100ms left, then stop\n        if (seek + delta_min >= seek_end) {")
sub("    bool som_heard = getenv","    state->exp_n_audio_ctx = params.audio_ctx; // som_first\n    bool som_heard = getenv")
sub("        som_heard = params.audio_ctx == 0 || params.audio_ctx == whisper_n_audio_ctx(ctx);\n","        som_heard = true;\n")
f.write_text(s)
h=r/'include/whisper.h';t=h.read_text();o="    WHISPER_API int whisper_lang_auto_detect(\n";assert t.count(o)==1
h.write_text(t.replace(o,"    WHISPER_API void whisper_som_range(struct whisper_context * ctx, int from, int n);\n    WHISPER_API int whisper_som_probs(struct whisper_context * ctx, int from, int n, int n_threads, float * probs);\n"+o))
