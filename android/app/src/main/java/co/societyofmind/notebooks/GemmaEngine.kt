package co.societyofmind.notebooks

import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Content
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.Conversation
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.ResponseFormat
import com.google.ai.edge.litertlm.SamplerConfig
import com.google.ai.edge.litertlm.ThinkingConfig
import java.io.File
import java.io.FileOutputStream

/**
 * One Gemma 4 engine for the whole app. It starts on the graphics processor and falls back to the
 * CPU. All calls come from one worker thread; only [cancel] may come from another. Nothing here
 * uses the network. This file is in Kotlin because Google's library is made for a newer Java than
 * the one Android apps are built with, which only the Kotlin compiler can read.
 */
internal class GemmaEngine(private val model: File, dir: File) {
    private val cache = File(dir, "cache")
    private val gpuAttempt = File(dir, "gpu-attempt")
    private var engine: Engine? = null
    private var kind: String? = null
    @Volatile private var running: Conversation? = null

    fun isOpen() = engine != null
    fun backend() = kind

    /**
     * A driver fault can end the whole app. The marker survives that, so the next start goes
     * straight to the CPU instead of failing again.
     */
    fun forgetGpuFailure() { gpuAttempt.delete() }
    private fun mark() = FileOutputStream(gpuAttempt).use { it.write(1); it.fd.sync() }

    @Throws(Exception::class)
    fun open(allowGpu: Boolean) {
        if (engine != null) return
        if (!cache.mkdirs() && !cache.isDirectory) throw NativeModelPolicy.failure("storage")
        if (allowGpu && !gpuAttempt.isFile) {
            mark()
            try { start(true); return } catch (e: Exception) { close() } catch (e: LinkageError) { close() }
        }
        start(false)
    }

    private fun start(gpu: Boolean) {
        val next = Engine(EngineConfig(
            modelPath = model.absolutePath,
            backend = if (gpu) Backend.GPU() else Backend.CPU(),
            visionBackend = if (gpu) Backend.GPU() else Backend.CPU(),
            maxNumTokens = CONTEXT, maxNumImages = 1, cacheDir = cache.absolutePath))
        try { next.initialize() } catch (e: Throwable) { runCatching { next.close() }; throw e }
        engine = next
        kind = if (gpu) "gpu" else "cpu"
    }

    /** [png] may be null. The answer always follows the given expression. */
    fun answer(system: String, user: String, regex: String, png: ByteArray?): String {
        val config = ConversationConfig(
            systemInstruction = Contents.of(system),
            samplerConfig = SamplerConfig(topK = 1, topP = 1.0, temperature = 0.0, seed = 1),
            automaticToolCalling = false, maxOutputToken = ANSWER,
            thinkingConfig = ThinkingConfig(enableThinking = false), enableResponseFormat = true)
        val parts = listOfNotNull(png?.let { Content.ImageBytes(it) }, Content.Text(user))
        return checkNotNull(engine).createConversation(config).use { conversation ->
            running = conversation
            try {
                val reply = conversation.sendMessage(Contents.of(parts), maxOutputToken = ANSWER,
                    thinkingConfig = ThinkingConfig(enableThinking = false), responseFormat = ResponseFormat.regex(regex))
                if (kind == "gpu") gpuAttempt.delete()
                reply.contents.toString()
            } finally { running = null }
        }
    }

    fun cancel() { running?.let { runCatching { it.cancelProcess() } } }

    fun close() {
        val old = engine
        engine = null
        kind = null
        old?.let { runCatching { it.close() } }
    }

    companion object {
        /** Same limits as the Ubuntu app: 8192 tokens in all, 1024 of them the answer. */
        const val CONTEXT = 8192
        const val ANSWER = 1024
    }
}
