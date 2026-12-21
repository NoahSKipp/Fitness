package com.anvil.app

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.util.ArrayDeque
import java.util.Collections
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

data class WearAdbEndpoint(
    val id: String,
    val serviceName: String,
    val host: String,
    val port: Int,
    val kind: String // "pairing" | "connect" | "legacy"
)

/**
 * Remote-device-aware NSD/mDNS scanner for Wear OS Wireless Debugging endpoints.
 * Intentionally replaces libadb-android's AdbMdns, which filters for loopback/self IPs only.
 */
class WearAdbMdnsScanner(
    context: Context,
    private val onEndpointsChanged: (List<WearAdbEndpoint>) -> Unit
) {
    private val appContext = context.applicationContext
    private val nsdManager = appContext.getSystemService(Context.NSD_SERVICE) as? NsdManager
    private val wifiManager = appContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager

    private val lock = Any()
    private val running = AtomicBoolean(false)
    private var multicastLock: WifiManager.MulticastLock? = null
    private var localIps: Set<String> = emptySet()

    private val discoveryListeners = mutableListOf<NsdManager.DiscoveryListener>()
    private val endpoints = ConcurrentHashMap<String, WearAdbEndpoint>()
    private val serviceIdByName = ConcurrentHashMap<String, String>()

    // API 34+ callbacks
    private val infoCallbacks = ConcurrentHashMap<String, NsdManager.ServiceInfoCallback>()
    private var callbackExecutor: ExecutorService? = null

    // API <34 sequential resolve queue to avoid FAILURE_ALREADY_ACTIVE
    private val resolveQueue = ArrayDeque<Pair<String, NsdServiceInfo>>()
    private val resolvingLegacy = AtomicBoolean(false)

    companion object {
        private val SERVICE_TYPES = listOf(
            "_adb-tls-pairing._tcp." to "pairing",
            "_adb-tls-connect._tcp." to "connect",
            "_adb._tcp." to "legacy"
        )

        private fun kindRank(kind: String): Int = when (kind) {
            "pairing" -> 0
            "connect" -> 1
            else -> 2
        }
    }

    fun start() {
        val manager = nsdManager ?: return
        if (!running.compareAndSet(false, true)) return

        localIps = collectLocalIpAddresses()
        endpoints.clear()
        serviceIdByName.clear()
        synchronized(resolveQueue) {
            resolveQueue.clear()
        }
        resolvingLegacy.set(false)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            callbackExecutor = Executors.newSingleThreadExecutor()
        }

        try {
            val lockObj = wifiManager?.createMulticastLock("anvil_wear_mdns")?.apply {
                setReferenceCounted(false)
                acquire()
            }
            multicastLock = lockObj
        } catch (_: Exception) {
            // Best-effort; some OEM ROMs restrict multicast lock but still allow NSD
        }

        for ((serviceType, kind) in SERVICE_TYPES) {
            val listener = createDiscoveryListener(kind)
            try {
                manager.discoverServices(serviceType, NsdManager.PROTOCOL_DNS_SD, listener)
                synchronized(lock) {
                    discoveryListeners.add(listener)
                }
            } catch (_: Exception) {
                // Skip service type if NSD rejects registration
            }
        }
    }

    fun stop() {
        if (!running.compareAndSet(true, false)) return
        val manager = nsdManager

        val listenersCopy = synchronized(lock) {
            val copy = discoveryListeners.toList()
            discoveryListeners.clear()
            copy
        }
        for (listener in listenersCopy) {
            try {
                manager?.stopServiceDiscovery(listener)
            } catch (_: Exception) {
                // Already stopped or failed to start
            }
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            val callbacksCopy = infoCallbacks.values.toList()
            infoCallbacks.clear()
            for (cb in callbacksCopy) {
                try {
                    manager?.unregisterServiceInfoCallback(cb)
                } catch (_: Exception) {
                    // ignore
                }
            }
        }

        synchronized(resolveQueue) {
            resolveQueue.clear()
        }
        resolvingLegacy.set(false)

        callbackExecutor?.shutdownNow()
        callbackExecutor = null

        try {
            if (multicastLock?.isHeld == true) {
                multicastLock?.release()
            }
        } catch (_: Exception) {
            // ignore
        }
        multicastLock = null
    }

    fun currentEndpoints(): List<WearAdbEndpoint> =
        endpoints.values.sortedWith(compareBy({ kindRank(it.kind) }, { it.serviceName }, { it.host }, { it.port }))

    private fun createDiscoveryListener(kind: String): NsdManager.DiscoveryListener {
        return object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(serviceType: String) {}
            override fun onDiscoveryStopped(serviceType: String) {}
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {}
            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {}

            override fun onServiceFound(serviceInfo: NsdServiceInfo) {
                if (!running.get()) return
                val manager = nsdManager ?: return
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                    registerCallbackApi34(manager, kind, serviceInfo)
                } else {
                    enqueueLegacyResolve(manager, kind, serviceInfo)
                }
            }

            override fun onServiceLost(serviceInfo: NsdServiceInfo) {
                val key = "$kind:${serviceInfo.serviceName}"
                val removedId = serviceIdByName.remove(key) ?: key
                var changed = false
                if (endpoints.remove(removedId) != null) changed = true
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                    val cb = infoCallbacks.remove(key)
                    if (cb != null) {
                        try {
                            nsdManager?.unregisterServiceInfoCallback(cb)
                        } catch (_: Exception) {
                            // ignore
                        }
                    }
                }
                if (changed && running.get()) {
                    onEndpointsChanged(currentEndpoints())
                }
            }
        }
    }

    private fun registerCallbackApi34(
        manager: NsdManager,
        kind: String,
        serviceInfo: NsdServiceInfo
    ) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return
        val executor = callbackExecutor ?: return
        val key = "$kind:${serviceInfo.serviceName}"
        if (infoCallbacks.containsKey(key)) return

        val callback = object : NsdManager.ServiceInfoCallback {
            override fun onServiceInfoCallbackRegistrationFailed(errorCode: Int) {
                infoCallbacks.remove(key)
            }

            override fun onServiceUpdated(updated: NsdServiceInfo) {
                if (!running.get()) return
                val chosen = pickRemoteAddress(updated.hostAddresses) ?: return
                upsertEndpoint(kind, updated.serviceName, chosen, updated.port)
            }

            override fun onServiceLost() {
                val removedId = serviceIdByName.remove(key)
                if (removedId != null && endpoints.remove(removedId) != null && running.get()) {
                    onEndpointsChanged(currentEndpoints())
                }
            }

            override fun onServiceInfoCallbackUnregistered() {
                infoCallbacks.remove(key)
            }
        }

        infoCallbacks[key] = callback
        try {
            manager.registerServiceInfoCallback(serviceInfo, executor, callback)
        } catch (_: Exception) {
            infoCallbacks.remove(key)
        }
    }

    private fun enqueueLegacyResolve(
        manager: NsdManager,
        kind: String,
        serviceInfo: NsdServiceInfo
    ) {
        synchronized(resolveQueue) {
            resolveQueue.addLast(kind to serviceInfo)
        }
        drainLegacyQueue(manager)
    }

    @Suppress("DEPRECATION")
    private fun drainLegacyQueue(manager: NsdManager) {
        if (!running.get()) return
        if (!resolvingLegacy.compareAndSet(false, true)) return

        val next = synchronized(resolveQueue) {
            resolveQueue.pollFirst()
        }
        if (next == null) {
            resolvingLegacy.set(false)
            return
        }

        val (kind, serviceInfo) = next
        try {
            manager.resolveService(
                serviceInfo,
                object : NsdManager.ResolveListener {
                    override fun onResolveFailed(info: NsdServiceInfo, errorCode: Int) {
                        resolvingLegacy.set(false)
                        drainLegacyQueue(manager)
                    }

                    override fun onServiceResolved(resolved: NsdServiceInfo) {
                        try {
                            if (running.get()) {
                                val host = resolved.host
                                val chosen = if (host != null) {
                                    pickRemoteAddress(listOf(host))
                                } else {
                                    null
                                }
                                if (chosen != null && resolved.port in 1..65535) {
                                    upsertEndpoint(kind, resolved.serviceName, chosen, resolved.port)
                                }
                            }
                        } finally {
                            resolvingLegacy.set(false)
                            drainLegacyQueue(manager)
                        }
                    }
                }
            )
        } catch (_: Exception) {
            resolvingLegacy.set(false)
            drainLegacyQueue(manager)
        }
    }

    private fun upsertEndpoint(kind: String, serviceName: String, host: String, port: Int) {
        if (port !in 1..65535) return
        val id = "$kind:$host:$port"
        val key = "$kind:$serviceName"
        serviceIdByName[key] = id
        val ep = WearAdbEndpoint(
            id = id,
            serviceName = serviceName,
            host = host,
            port = port,
            kind = kind
        )
        val prev = endpoints.put(id, ep)
        if (prev != ep) {
            onEndpointsChanged(currentEndpoints())
        }
    }

    private fun pickRemoteAddress(addresses: List<InetAddress>): String? {
        val candidates = addresses.mapNotNull { addr ->
            if (addr.isLoopbackAddress || addr.isLinkLocalAddress || addr.isMulticastAddress) {
                return@mapNotNull null
            }
            val raw = addr.hostAddress?.substringBefore('%') ?: return@mapNotNull null
            if (raw.startsWith("127.") || raw == "::1" || raw.startsWith("fe80:", ignoreCase = true)) {
                return@mapNotNull null
            }
            if (localIps.contains(raw)) {
                return@mapNotNull null
            }
            addr to raw
        }
        val ipv4 = candidates.firstOrNull { it.first is Inet4Address }?.second
        return ipv4 ?: candidates.firstOrNull()?.second
    }

    private fun collectLocalIpAddresses(): Set<String> {
        val ips = mutableSetOf<String>()
        try {
            val interfaces = NetworkInterface.getNetworkInterfaces() ?: return emptySet()
            for (iface in Collections.list(interfaces)) {
                if (iface.isLoopback) continue
                for (addr in Collections.list(iface.inetAddresses)) {
                    val raw = addr.hostAddress?.substringBefore('%') ?: continue
                    ips.add(raw)
                }
            }
        } catch (_: Exception) {
            // ignore
        }
        return ips
    }
}
