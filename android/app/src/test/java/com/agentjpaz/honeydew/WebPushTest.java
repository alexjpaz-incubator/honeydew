package com.agentjpaz.honeydew;

import static org.junit.Assert.assertEquals;

import com.google.crypto.tink.apps.fixed_webpush.WebPushHybridDecrypt;
import java.util.Base64;
import org.junit.Test;

/** The library opens what src/push.js in the web app makes: its test has this same RFC 8291 example. */
public final class WebPushTest {
    private static byte[] bytes(String text) {
        return Base64.getUrlDecoder().decode(text);
    }

    @Test
    public void opensTheServersMessages() throws Exception {
        byte[] message = new WebPushHybridDecrypt.Builder()
                .withAuthSecret(bytes("BTBZMqHH6r4Tts7J_aSIgg"))
                .withRecipientPublicKey(bytes(
                        "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"))
                .withRecipientPrivateKey(bytes("q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94"))
                .build()
                .decrypt(bytes("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS"
                        + "6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"),
                        null);
        assertEquals("When I grow up, I want to be a watermelon", new String(message));
    }
}
