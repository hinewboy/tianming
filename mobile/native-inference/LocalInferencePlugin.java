package com.tianming.history;

import android.app.ActivityManager;
import android.content.Context;
import android.os.Process;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "LocalInference")
public final class LocalInferencePlugin extends Plugin {
    private static final String MODEL = "Qwen3-1.7B-Q4_K_M.gguf";
    private static final long MODEL_BYTES = 1107409472L;
    private static final ScheduledThreadPoolExecutor WORKER = new ScheduledThreadPoolExecutor(1, task ->
        new Thread(() -> {
            Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND);
            task.run();
        }, "tianming-inference"));
    private static final AtomicBoolean BUSY = new AtomicBoolean();
    private static ScheduledFuture<?> idleUnload;

    private static native boolean loadModel(byte[] path);
    private static native byte[] generate(byte[] prompt, int limit, int threads, int budget, int mode);
    private static native void unload();

    @PluginMethod
    public void complete(PluginCall call) {
        final String prompt = call.getString("prompt", "");
        final int limit = call.getInt("limit", 32);
        final int budget = call.getInt("budgetMs", 10000);
        final int mode = call.getInt("mode", 0);
        if (prompt.isEmpty() || prompt.length() > 2000) {
            call.reject("Invalid local prompt");
            return;
        }
        ActivityManager.MemoryInfo memory = new ActivityManager.MemoryInfo();
        ((ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE)).getMemoryInfo(memory);
        if (memory.lowMemory || memory.availMem < 1600L * 1024 * 1024 || !BUSY.compareAndSet(false, true)) {
            call.reject("Local model busy or memory unavailable");
            return;
        }
        WORKER.execute(() -> {
            boolean libraryLoaded = false;
            try {
                if (idleUnload != null) idleUnload.cancel(false);
                System.loadLibrary("tianming_local");
                libraryLoaded = true;
                File weights = prepareModel(getContext());
                if (!loadModel(weights.getAbsolutePath().getBytes(StandardCharsets.UTF_8))) {
                    throw new IOException("Cannot load model");
                }
                int threads = Math.min(4, Math.max(1, Runtime.getRuntime().availableProcessors() / 2));
                byte[] answer = generate(prompt.getBytes(StandardCharsets.UTF_8), limit, threads, budget, mode);
                JSObject result = new JSObject();
                result.put("text", new String(answer, StandardCharsets.UTF_8));
                result.put("mode", mode);
                call.resolve(result);
            } catch (Exception | LinkageError error) {
                call.reject("Local inference unavailable");
            } finally {
                if (libraryLoaded) idleUnload = WORKER.schedule(LocalInferencePlugin::unload, 90, TimeUnit.SECONDS);
                BUSY.set(false);
            }
        });
    }

    private static File prepareModel(Context context) throws IOException {
        File target = new File(context.getNoBackupFilesDir(), MODEL);
        if (target.length() == MODEL_BYTES) return target;
        if (target.getParentFile().getUsableSpace() < MODEL_BYTES + 64 * 1024 * 1024) {
            throw new IOException("Insufficient model storage");
        }
        File staging = new File(target.getParentFile(), MODEL + ".part");
        try {
            try (InputStream input = context.getAssets().open("public/vendor/models/" + MODEL);
                 FileOutputStream output = new FileOutputStream(staging)) {
                byte[] buffer = new byte[256 * 1024];
                int size;
                while ((size = input.read(buffer)) != -1) output.write(buffer, 0, size);
                output.getFD().sync();
            }
            if (staging.length() != MODEL_BYTES || !staging.renameTo(target)) {
                throw new IOException("Incomplete model extraction");
            }
            return target;
        } finally {
            if (staging.exists()) staging.delete();
        }
    }
}
