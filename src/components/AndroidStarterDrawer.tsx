import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, Smartphone, X } from 'lucide-react';
import { firebaseProjectConfig } from '../firebase';

interface AndroidStarterDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

interface KotlinFile {
  id: string;
  filename: string;
  label: string;
  code: string;
}

export const AndroidStarterDrawer: React.FC<AndroidStarterDrawerProps> = ({
  isOpen,
  onClose,
}) => {
  const files: KotlinFile[] = useMemo(() => {
    const projectId = firebaseProjectConfig.projectId;
    const databaseId = firebaseProjectConfig.firestoreDatabaseId;
    const projectNumber = firebaseProjectConfig.messagingSenderId;
    const backendOrigin =
      typeof window !== 'undefined'
        ? window.location.origin
        : 'https://your-backend.run.app';

    return [
      {
        id: 'gradle',
        filename: 'build.gradle.kts',
        label: 'Gradle',
        code: `// App-level build.gradle.kts (Android Studio)
// Project ID: ${projectId}
// Requires minSdk = 24+ and Android 10 (API 29+) with Google Play services for PNV

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.google.gms.google-services")
}

android {
    defaultConfig {
        minSdk = 24
    }
}

dependencies {
    implementation(platform("com.google.firebase:firebase-bom:33.9.0"))
    implementation("com.google.firebase:firebase-auth-ktx")
    implementation("com.google.firebase:firebase-firestore-ktx")
    // Firebase Phone Number Verification (carrier-verified, no SMS OTP friction)
    implementation("com.google.firebase:firebase-phone-number-verification")

    implementation(platform("androidx.compose:compose-bom:2025.02.00"))
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.activity:activity-compose:1.10.0")
}`,
      },
      {
        id: 'pnv',
        filename: 'PhoneVerificationManager.kt',
        label: 'Android PNV',
        code: `package com.roottalk.chat.auth

import android.app.Activity
import com.google.firebase.pnv.FirebasePhoneNumberVerification
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

data class VerifiedPhoneResult(
    val phoneNumber: String,
    val isTestNumber: Boolean
)

class PhoneVerificationManager(
    private val backendBaseUrl: String = "${backendOrigin}"
) {
    private val fpnv = FirebasePhoneNumberVerification.getInstance()

    /**
     * Optional SIM-less testing during development:
     * Generate a test token in Firebase Console -> Security -> Phone Verification -> Settings -> Testing
     */
    fun enableTestSession(testToken: String) {
        fpnv.enableTestSession(testToken)
    }

    suspend fun verifyPhoneWithCarrier(activity: Activity): VerifiedPhoneResult {
        val nonce = fetchNonceFromBackend()
        val response = fpnv.getVerifiedPhoneNumber(activity, nonce).await()
        return verifySignedTokenOnBackend(
            signedToken = response.token,
            nonce = nonce,
            allowTestMode = false
        )
    }

    private suspend fun fetchNonceFromBackend(): String = withContext(Dispatchers.IO) {
        val url = URL("$backendBaseUrl/api/pnv/nonce")
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 10_000
            readTimeout = 10_000
        }
        val body = conn.inputStream.bufferedReader().use { it.readText() }
        JSONObject(body).getString("nonce")
    }

    private suspend fun verifySignedTokenOnBackend(
        signedToken: String,
        nonce: String,
        allowTestMode: Boolean
    ): VerifiedPhoneResult = withContext(Dispatchers.IO) {
        val url = URL("$backendBaseUrl/api/pnv/verify")
        val payload = JSONObject()
            .put("token", signedToken)
            .put("nonce", nonce)
            .put("allowTestMode", allowTestMode)
            .toString()

        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
            outputStream.use { it.write(payload.toByteArray()) }
        }

        val status = conn.responseCode
        val stream = if (status in 200..299) conn.inputStream else conn.errorStream
        val json = JSONObject(stream.bufferedReader().use { it.readText() })

        if (status !in 200..299 || !json.optBoolean("verified", false)) {
            throw IllegalStateException(json.optString("error", "PNV verification failed"))
        }

        VerifiedPhoneResult(
            phoneNumber = json.getString("phoneNumber"),
            isTestNumber = json.optBoolean("isTestNumber", false)
        )
    }
}`,
      },
      {
        id: 'repo',
        filename: 'ChatRepository.kt',
        label: 'Firestore Repo',
        code: `package com.roottalk.chat.data

import com.google.firebase.Timestamp
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Query
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.tasks.await

import java.security.SecureRandom

data class ChatMessageItem(
    val id: String = "",
    val senderId: String = "",
    val text: String = "",
    val createdAt: Timestamp? = null
)

class ChatRepository(
    // Uses the exact same Firestore database ID as the web app
    private val db: FirebaseFirestore = FirebaseFirestore.getInstance("${databaseId}")
) {
    private val random = SecureRandom()

    fun canonicalChatId(uidA: String, uidB: String): String =
        if (uidA < uidB) "\${uidA}_\${uidB}" else "\${uidB}_\${uidA}"

    fun generateUniqueId(): String =
        (1000 + random.nextInt(9000)).toString()

    suspend fun createProfileWithUniqueId(uid: String, displayName: String): String {
        val cleanName = displayName.trim().take(50)
        repeat(6) {
            val uniqueId = generateUniqueId()
            val dirRef = db.collection("userIdDirectory").document(uniqueId)
            val existing = dirRef.get().await()
            if (existing.exists()) return@repeat

            val batch = db.batch()
            val userRef = db.collection("users").document(uid)
            batch.set(
                userRef,
                mapOf(
                    "uid" to uid,
                    "uniqueId" to uniqueId,
                    "displayName" to cleanName,
                    "createdAt" to FieldValue.serverTimestamp(),
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            )
            batch.set(
                dirRef,
                mapOf(
                    "uid" to uid,
                    "uniqueId" to uniqueId,
                    "displayName" to cleanName,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            )
            batch.commit().await()
            return uniqueId
        }
        throw IllegalStateException("Could not allocate a unique RootTalk ID")
    }

    suspend fun addContactByUniqueId(
        ownerUid: String,
        targetUniqueId: String,
        customNickname: String? = null
    ): Boolean {
        val normalized = targetUniqueId.trim().uppercase()
        val dirSnap = db.collection("userIdDirectory").document(normalized).get().await()
        if (!dirSnap.exists()) return false

        val contactUid = dirSnap.getString("uid") ?: return false
        if (contactUid == ownerUid) return false
        val name = (customNickname?.takeIf { it.isNotBlank() }
            ?: dirSnap.getString("displayName") ?: normalized).take(50)

        db.collection("users").document(ownerUid)
            .collection("contacts").document(contactUid)
            .set(
                mapOf(
                    "contactUid" to contactUid,
                    "uniqueId" to normalized,
                    "nickname" to name,
                    "addedAt" to FieldValue.serverTimestamp()
                )
            ).await()
        return true
    }

    fun observeMessages(chatId: String): Flow<List<ChatMessageItem>> = callbackFlow {
        val reg = db.collection("chats").document(chatId)
            .collection("messages")
            .orderBy("createdAt", Query.Direction.ASCENDING)
            .limitToLast(60)
            .addSnapshotListener { snapshot, error ->
                if (error != null) {
                    close(error)
                    return@addSnapshotListener
                }
                val items = snapshot?.documents?.map { doc ->
                    ChatMessageItem(
                        id = doc.id,
                        senderId = doc.getString("senderId").orEmpty(),
                        text = doc.getString("text").orEmpty(),
                        createdAt = doc.getTimestamp("createdAt")
                    )
                }.orEmpty()
                trySend(items)
            }
        awaitClose { reg.remove() }
    }

    suspend fun sendMessage(
        myUid: String,
        myName: String,
        myUniqueId: String,
        peerUid: String,
        peerName: String,
        peerUniqueId: String,
        text: String
    ) {
        val trimmed = text.trim().take(2000)
        if (trimmed.isEmpty()) return

        val chatId = canonicalChatId(myUid, peerUid)
        val myFirst = myUid < peerUid
        val chatRef = db.collection("chats").document(chatId)
        val msgRef = chatRef.collection("messages").document()
        val existing = chatRef.get().await()

        val batch = db.batch()
        if (existing.exists()) {
            batch.update(
                chatRef,
                mapOf(
                    "lastMessageText" to trimmed.take(1000),
                    "lastMessageSenderId" to myUid,
                    "lastMessageAt" to FieldValue.serverTimestamp(),
                    "unreadCount0" to if (myFirst) 0L else FieldValue.increment(1),
                    "unreadCount1" to if (myFirst) FieldValue.increment(1) else 0L
                )
            )
        } else {
            batch.set(
                chatRef,
                mapOf(
                    "participantIds" to if (myFirst) listOf(myUid, peerUid) else listOf(peerUid, myUid),
                    "participantNames" to if (myFirst) listOf(myName, peerName) else listOf(peerName, myName),
                    "participantUniqueIds" to if (myFirst) listOf(myUniqueId, peerUniqueId) else listOf(peerUniqueId, myUniqueId),
                    "lastMessageText" to trimmed.take(1000),
                    "lastMessageSenderId" to myUid,
                    "lastMessageAt" to FieldValue.serverTimestamp(),
                    "unreadCount0" to if (myFirst) 0L else 1L,
                    "unreadCount1" to if (myFirst) 1L else 0L,
                    "createdAt" to FieldValue.serverTimestamp()
                )
            )
        }
        batch.set(
            msgRef,
            mapOf(
                "senderId" to myUid,
                "text" to trimmed,
                "createdAt" to FieldValue.serverTimestamp()
            )
        )
        batch.commit().await()
    }
}`,
      },
      {
        id: 'compose',
        filename: 'ChatScreen.kt',
        label: 'Compose UI',
        code: `package com.roottalk.chat.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.roottalk.chat.data.ChatMessageItem

private val OledBlack = Color(0xFF000000)
private val SurfaceDark = Color(0xFF14171F)
private val SkyAccent = Color(0xFF0EA5E9)

@Composable
fun ChatScreen(
    peerName: String,
    peerUniqueId: String,
    currentUid: String,
    messages: List<ChatMessageItem>,
    onSend: (String) -> Unit
) {
    var draft by remember { mutableStateOf("") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(OledBlack)
            .imePadding()
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(Color(0xFF0B0D11))
                .padding(horizontal = 16.dp, vertical = 12.dp)
        ) {
            Text(text = peerName, color = Color(0xFFF4F5F7), style = MaterialTheme.typography.titleMedium)
            Text(text = peerUniqueId, color = Color(0xFF9CA3AF), style = MaterialTheme.typography.bodySmall)
        }

        LazyColumn(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            contentPadding = PaddingValues(vertical = 12.dp)
        ) {
            items(messages, key = { it.id }) { msg ->
                val isMine = msg.senderId == currentUid
                Box(
                    modifier = Modifier.fillMaxWidth(),
                    contentAlignment = if (isMine) Alignment.CenterEnd else Alignment.CenterStart
                ) {
                    Surface(
                        color = if (isMine) SkyAccent else SurfaceDark,
                        shape = RoundedCornerShape(16.dp)
                    ) {
                        Text(
                            text = msg.text,
                            color = if (isMine) OledBlack else Color(0xFFF4F5F7),
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp)
                        )
                    }
                }
            }
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(Color(0xFF0B0D11))
                .padding(12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            OutlinedTextField(
                value = draft,
                onValueChange = { draft = it },
                modifier = Modifier.weight(1f),
                placeholder = { Text("Message...") },
                singleLine = true
            )
            Spacer(modifier = Modifier.width(8.dp))
            Button(
                onClick = {
                    if (draft.isNotBlank()) {
                        onSend(draft)
                        draft = ""
                    }
                },
                colors = ButtonDefaults.buttonColors(containerColor = SkyAccent, contentColor = OledBlack)
            ) {
                Text("Send")
            }
        }
    }
}`,
      },
      {
        id: 'backend',
        filename: 'pnv-verify-endpoint.md',
        label: 'PNV Backend API',
        code: `# Live Backend PNV Verification Endpoints (already running on this server)

1. Generate single-use nonce before invoking Android PNV:
   GET ${backendOrigin}/api/pnv/nonce
   -> { "nonce": "<64-char hex>", "expiresInSeconds": 300 }

2. Verify signed ES256 token returned by FirebasePhoneNumberVerification:
   POST ${backendOrigin}/api/pnv/verify
   Content-Type: application/json
   Body:
   {
     "token": "<signed_jwt_from_android_fpnv>",
     "nonce": "<nonce_used_in_getVerifiedPhoneNumber>",
     "allowTestMode": false
   }

   Checks performed automatically by server.ts:
   - Fetches & caches ES256 public keys from https://fpnv.googleapis.com/v1beta/jwks
   - Verifies ES256 signature against matching key ID (kid)
   - Validates exp (not expired)
   - Validates iss == https://fpnv.googleapis.com/projects/${projectNumber}
   - Validates aud matches ${projectId} / ${projectNumber}
   - Rejects test_number: true tokens unless allowTestMode === true`,
      },
      {
        id: 'contact-sync',
        filename: 'ContactSyncHelper.kt',
        label: 'Contact Sync',
        code: `package com.roottalk.chat.contacts

import android.content.Context
import android.provider.ContactsContract
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import kotlinx.coroutines.tasks.await

/**
 * Add to AndroidManifest.xml:
 * <uses-permission android:name="android.permission.READ_CONTACTS" />
 * Request Manifest.permission.READ_CONTACTS at runtime before calling syncPhoneContacts().
 *
 * Automatically reads saved phone numbers from the device phonebook, normalizes them to E.164,
 * performs exact-match lookups against phoneDirectory/p_<digits>, and saves matching
 * RootTalk users into users/<myUid>/contacts/<contactUid>.
 */
class ContactSyncHelper(
    private val db: FirebaseFirestore,
    private val defaultCountryCode: String = "+91"
) {
    fun normalizeToE164(raw: String): String? {
        var cleaned = raw.trim().replace(Regex("[\\\\s\\\\-().]"), "")
        if (cleaned.startsWith("00")) cleaned = "+" + cleaned.drop(2)
        if (cleaned.startsWith("+")) {
            val e164 = "+" + cleaned.drop(1).filter { it.isDigit() }
            return e164.takeIf { it.matches(Regex("^\\\\+[1-9][0-9]{6,14}$")) }
        }
        val digits = cleaned.filter { it.isDigit() }
        val cc = defaultCountryCode.filter { it.isDigit() }.ifEmpty { "91" }
        val candidate = when {
            digits.startsWith("0") && digits.length in 9..12 -> "+$cc" + digits.drop(1)
            digits.length in 7..10 -> "+$cc$digits"
            digits.length in 11..15 -> "+$digits"
            else -> return null
        }
        return candidate.takeIf { it.matches(Regex("^\\\\+[1-9][0-9]{6,14}$")) }
    }

    suspend fun syncPhoneContacts(
        context: Context,
        myUid: String,
        myPhoneE164: String?
    ): Int {
        val phoneToName = linkedMapOf<String, String>()
        val projection = arrayOf(
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER
        )
        context.contentResolver.query(
            ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
            projection,
            null,
            null,
            null
        )?.use { cursor ->
            val nameIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)
            val numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)
            while (cursor.moveToNext()) {
                val rawNum = if (numIdx >= 0) cursor.getString(numIdx).orEmpty() else ""
                val e164 = normalizeToE164(rawNum) ?: continue
                if (e164 == myPhoneE164) continue
                val name = if (nameIdx >= 0) cursor.getString(nameIdx).orEmpty().trim() else e164
                phoneToName.putIfAbsent(e164, name.take(50))
            }
        }

        var addedCount = 0
        for ((e164, localName) in phoneToName.entries.take(100)) {
            val phoneKey = "p_" + e164.filter { it.isDigit() }
            val dirSnap = db.collection("phoneDirectory").document(phoneKey).get().await()
            if (!dirSnap.exists()) continue

            val contactUid = dirSnap.getString("uid") ?: continue
            if (contactUid == myUid) continue
            val uniqueId = dirSnap.getString("uniqueId")
            val displayName = localName.ifBlank { dirSnap.getString("displayName") ?: "RootTalk User" }

            val contactRef = db.collection("users").document(myUid)
                .collection("contacts").document(contactUid)
            if (!contactRef.get().await().exists()) {
                val payload = hashMapOf<String, Any>(
                    "contactUid" to contactUid,
                    "phoneNumber" to e164,
                    "nickname" to displayName.take(50),
                    "addedAt" to FieldValue.serverTimestamp()
                )
                if (!uniqueId.isNullOrBlank()) payload["uniqueId"] = uniqueId
                contactRef.set(payload).await()
                addedCount++
            }
        }
        return addedCount
    }
}`,
      },
    ];
  }, []);

  const [activeId, setActiveId] = useState<string>('gradle');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!isOpen) return null;

  const activeFile = files.find((f) => f.id === activeId) ?? files[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.code);
      setCopiedId(activeFile.id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Fallback ignored
    }
  };

  const handleDownload = () => {
    const blob = new Blob([activeFile.code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = activeFile.filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="android-starter-title"
    >
      <div className="w-full max-w-3xl h-full bg-white border-l border-[#E4E8EB] shadow-2xl flex flex-col">
        <div className="rt-topo-surface text-white px-5 sm:px-6 h-16 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-full bg-white text-[#0B1A1F] flex items-center justify-center shrink-0 shadow-sm">
              <Smartphone className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2
                id="android-starter-title"
                className="font-display text-base font-bold text-white truncate"
              >
                Kotlin Android Starter
              </h2>
              <p className="text-xs text-white/75 truncate">
                Google Sign-In + Unique ID (PNV optional) ·{' '}
                <span className="font-mono">{firebaseProjectConfig.projectId}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Android code drawer"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 sm:px-6 py-3 bg-white border-b border-[#E4E8EB] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-[#F4F6F7] rounded-full overflow-x-auto no-scrollbar">
            {files.map((file) => (
              <button
                key={file.id}
                type="button"
                onClick={() => setActiveId(file.id)}
                className={`min-h-[36px] px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  file.id === activeFile.id
                    ? 'bg-white text-[#0E1C21] shadow-sm'
                    : 'text-[#64747C] hover:text-[#0E1C21]'
                }`}
              >
                {file.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopy}
              className="min-h-[38px] px-4 rounded-full bg-[#F4F6F7] border border-[#E4E8EB] hover:border-[#C94626]/40 text-xs font-semibold text-[#0E1C21] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              {copiedId === activeFile.id ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#C94626]" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#526068]" />
                  Copy
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="min-h-[38px] px-4 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Download {activeFile.filename}
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-5 sm:p-6 bg-[#0B1A1F]">
          <div className="text-xs font-mono text-[#EC6A4A] mb-3">
            {activeFile.filename}
          </div>
          <pre className="text-xs sm:text-[13px] leading-relaxed font-mono text-[#F4F6F7] whitespace-pre overflow-x-auto">
            <code>{activeFile.code}</code>
          </pre>
        </div>
      </div>
    </div>
  );
};
