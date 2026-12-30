"""python3 scripts/whisper-one-listen.py <whisper.cpp source>. For every piece of sound whisper works out what was heard
twice: once to find the language, and the very same once more to write it down. The second time takes the first one's
result. It is the same numbers, so the same words, in about half the time."""
import pathlib,sys
f=pathlib.Path(sys.argv[1])/'src/whisper.cpp';s=f.read_text(encoding='utf-8') # Windows would guess another one.
for old,new in [
 ("    // auto-detect language if not specified\n","    bool som_heard = false;\n    // auto-detect language if not specified\n"),
 ("        state->lang_id = lang_id;\n        params.language = whisper_lang_str(lang_id);\n",
  "        state->lang_id = lang_id;\n        som_heard = params.audio_ctx == 0 || params.audio_ctx == whisper_n_audio_ctx(ctx);\n        params.language = whisper_lang_str(lang_id);\n"),
 ("        if (!whisper_encode_internal(*ctx, *state, seek, params.n_threads, params.abort_callback, params.abort_callback_user_data)) {\n",
  "        if (som_heard && seek == 0) {\n            som_heard = false;\n        } else if (!whisper_encode_internal(*ctx, *state, seek, params.n_threads, params.abort_callback, params.abort_callback_user_data)) {\n"),
]:
    assert s.count(old)==1,(s.count(old),old);s=s.replace(old,new)
f.write_text(s,encoding='utf-8',newline='\n')
