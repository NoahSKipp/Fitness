package com.anvil.app

import android.content.Context
import java.io.ByteArrayInputStream
import java.io.File
import java.math.BigInteger
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.PrivateKey
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.security.spec.PKCS8EncodedKeySpec
import java.util.Date
import org.bouncycastle.asn1.x500.X500Name
import org.bouncycastle.asn1.x509.BasicConstraints
import org.bouncycastle.asn1.x509.Extension
import org.bouncycastle.asn1.x509.KeyUsage
import org.bouncycastle.cert.jcajce.JcaX509CertificateConverter
import org.bouncycastle.cert.jcajce.JcaX509ExtensionUtils
import org.bouncycastle.cert.jcajce.JcaX509v3CertificateBuilder
import org.bouncycastle.operator.jcajce.JcaContentSignerBuilder

object WearAdbKeyStore {
    private const val PREFS_NAME = "anvil_wear_installer"
    private const val KEY_HAS_PAIRED = "has_paired"
    private const val KEY_LAST_HOST = "last_host"
    private const val KEY_LAST_CONNECT_PORT = "last_connect_port"
    private const val PRIVATE_KEY_FILE = "anvil_adb_key.pk8"
    private const val CERT_FILE = "anvil_adb_cert.der"

    private val lock = Any()

    data class AdbCredentials(
        val privateKey: PrivateKey,
        val certificate: X509Certificate
    )

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private fun keyFile(context: Context) = File(context.applicationContext.filesDir, PRIVATE_KEY_FILE)
    private fun certFile(context: Context) = File(context.applicationContext.filesDir, CERT_FILE)

    /**
     * Reconstructs a fresh PrivateKey and X509Certificate from disk on every call.
     * This is required because libadb-android's AdbConnection.close() invokes PrivateKey.destroy().
     */
    fun loadKeyPair(context: Context): AdbCredentials {
        synchronized(lock) {
            val pkFile = keyFile(context)
            val ctFile = certFile(context)
            if (pkFile.exists() && ctFile.exists()) {
                try {
                    return readFromDisk(pkFile, ctFile)
                } catch (_: Exception) {
                    pkFile.delete()
                    ctFile.delete()
                }
            }
            generateAndPersist(pkFile, ctFile)
            return readFromDisk(pkFile, ctFile)
        }
    }

    private fun readFromDisk(pkFile: File, ctFile: File): AdbCredentials {
        val pkBytes = pkFile.readBytes()
        val certBytes = ctFile.readBytes()
        val keyFactory = KeyFactory.getInstance("RSA")
        val privateKey = keyFactory.generatePrivate(PKCS8EncodedKeySpec(pkBytes))
        val certFactory = CertificateFactory.getInstance("X.509")
        val certificate = certFactory.generateCertificate(ByteArrayInputStream(certBytes)) as X509Certificate
        return AdbCredentials(privateKey, certificate)
    }

    private fun generateAndPersist(pkFile: File, ctFile: File) {
        val kpg = KeyPairGenerator.getInstance("RSA")
        kpg.initialize(2048)
        val kp = kpg.generateKeyPair()

        val now = System.currentTimeMillis()
        val notBefore = Date(now - 60_000L * 60L * 24L)
        val notAfter = Date(now + 1000L * 60L * 60L * 24L * 365L * 20L)
        val issuer = X500Name("CN=Anvil, O=Anvil")
        val serial = BigInteger.valueOf(now)

        val extUtils = JcaX509ExtensionUtils()
        val certBuilder = JcaX509v3CertificateBuilder(
            issuer,
            serial,
            notBefore,
            notAfter,
            issuer,
            kp.public
        )
        certBuilder.addExtension(Extension.basicConstraints, true, BasicConstraints(true))
        certBuilder.addExtension(
            Extension.keyUsage,
            true,
            KeyUsage(KeyUsage.digitalSignature or KeyUsage.keyCertSign or KeyUsage.cRLSign)
        )
        certBuilder.addExtension(
            Extension.subjectKeyIdentifier,
            false,
            extUtils.createSubjectKeyIdentifier(kp.public)
        )

        val signer = JcaContentSignerBuilder("SHA256withRSA").build(kp.private)
        val holder = certBuilder.build(signer)
        val certificate = JcaX509CertificateConverter().getCertificate(holder)

        writeAtomic(pkFile, kp.private.encoded)
        writeAtomic(ctFile, certificate.encoded)
    }

    private fun writeAtomic(target: File, data: ByteArray) {
        val parent = target.parentFile
        if (parent != null && !parent.exists()) {
            parent.mkdirs()
        }
        val tmp = File(target.parentFile, "${target.name}.tmp")
        tmp.writeBytes(data)
        if (!tmp.renameTo(target)) {
            target.writeBytes(data)
            tmp.delete()
        }
    }

    fun hasPaired(context: Context): Boolean = prefs(context).getBoolean(KEY_HAS_PAIRED, false)

    fun setHasPaired(context: Context, paired: Boolean) {
        prefs(context).edit().putBoolean(KEY_HAS_PAIRED, paired).apply()
    }

    fun getLastHost(context: Context): String? = prefs(context).getString(KEY_LAST_HOST, null)

    fun setLastHost(context: Context, host: String) {
        prefs(context).edit().putString(KEY_LAST_HOST, host).apply()
    }

    fun getLastConnectPort(context: Context): Int = prefs(context).getInt(KEY_LAST_CONNECT_PORT, 0)

    fun setLastConnectPort(context: Context, port: Int) {
        prefs(context).edit().putInt(KEY_LAST_CONNECT_PORT, port).apply()
    }

    fun resetPairing(context: Context) {
        synchronized(lock) {
            keyFile(context).delete()
            certFile(context).delete()
            prefs(context).edit().clear().apply()
            // Reset libadb-android's cached SSLContext so newly generated keys take effect immediately.
            try {
                val sslUtilsClass = Class.forName("io.github.muntashirakon.adb.SslUtils")
                val field = sslUtilsClass.getDeclaredField("sslContext")
                field.isAccessible = true
                field.set(null, null)
            } catch (_: Throwable) {
                // Non-fatal if library internals change
            }
        }
    }
}
