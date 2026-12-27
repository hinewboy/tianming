package com.tianming.history;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
public class LocalInferencePlugin {
    private static native boolean loadModel(byte[] path,long offset);
    private static native byte[] generate(byte[] prompt, int limit, int threads, int budget, int mode);
    private static native byte[] previewBytes();
    public static void main(String[] args) throws Exception {
        System.load(args[0]);
        if (!loadModel(args[1].getBytes(StandardCharsets.UTF_8),Long.parseLong(args[2]))) throw new IllegalStateException("Cannot load model");
        BufferedReader reader = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        for (String line; (line = reader.readLine()) != null;) {
            String[] input = line.split(" ", 4);
            byte[] p = Base64.getDecoder().decode(input[3]);
            long start = System.nanoTime();
            Thread preview = new Thread(() -> {
                try {
                    while (!Thread.interrupted()) {
                        Thread.sleep(50);
                        if (previewBytes().length > 2) {
                            System.err.println("FIRST_MS " + (System.nanoTime()-start)/1000000);
                            break;
                        }
                    }
                } catch (InterruptedException done) {}
            });
            preview.start();
            byte[] response = generate(p, Integer.parseInt(input[1]), 2,
                Integer.parseInt(input[2]), Integer.parseInt(input[0]));
            preview.interrupt();
            System.err.println("TOTAL_MS " + (System.nanoTime()-start)/1000000);
            System.out.println("result:" + Base64.getEncoder().encodeToString(response));
        }
    }
}
