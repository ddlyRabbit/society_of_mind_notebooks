#include "drivesession.h"
#include <QCryptographicHash>
#include <QDir>
#include <QFile>
#include <QJsonDocument>
#include <QJsonObject>
#include <QSaveFile>
#include <QStandardPaths>
#include <openssl/evp.h>
#include <openssl/rand.h>
#include <memory>
#include <sys/stat.h>
#include <unistd.h>

namespace {
constexpr int KeyBytes = 32, NonceBytes = 12, TagBytes = 16, MaxBytes = 16384;
const QByteArray Version("SoM-Drive-1");
QString record(const QString &base) { return base + "/drive-session.enc"; }

// Separate the wrapping key from the account cache, sync journal and exports.
// Like any file-backed credential this assumes a trusted local OS account.
QString keyDirectory(const QString &base) {
#ifdef SOM_DRIVE_TEST
    const QString config = base + "/test-config";
#else
    const auto config = QStandardPaths::writableLocation(QStandardPaths::AppConfigLocation);
    if (config.isEmpty()) return {};
#endif
    return config + "/drive-" + QString::fromLatin1(
        QCryptographicHash::hash(base.toUtf8(), QCryptographicHash::Sha256).toHex());
}

bool privatePath(const QString &path, bool directory) {
    struct stat st{};
    if (::lstat(QFile::encodeName(path).constData(), &st) != 0 || st.st_uid != ::geteuid()
        || (st.st_mode & 0077)) return false;
    return directory ? S_ISDIR(st.st_mode) : S_ISREG(st.st_mode) && st.st_nlink == 1;
}

QByteArray readPrivate(const QString &path) {
    QFile file(path);
    if (!privatePath(path, false) || !file.open(QIODevice::ReadOnly) || file.size() > MaxBytes) return {};
    return file.read(MaxBytes);
}

bool writePrivate(const QString &path, const QByteArray &data) {
    QSaveFile file(path);
    file.setDirectWriteFallback(false);
    return file.open(QIODevice::WriteOnly)
        && file.setPermissions(QFileDevice::ReadOwner | QFileDevice::WriteOwner)
        && file.write(data) == data.size() && file.commit();
}

unsigned char *bytes(QByteArray &a) { return reinterpret_cast<unsigned char *>(a.data()); }
using Cipher = std::unique_ptr<EVP_CIPHER_CTX, decltype(&EVP_CIPHER_CTX_free)>;

QByteArray cryptRecord(bool encrypt, QByteArray key, QByteArray nonce, QByteArray &tag,
                       QByteArray input, const QString &client) {
    if (key.size()!=KeyBytes || nonce.size()!=NonceBytes || tag.size()!=TagBytes ||
        input.isEmpty() || input.size()>MaxBytes || client.isEmpty()) return {};
    Cipher ctx(EVP_CIPHER_CTX_new(), EVP_CIPHER_CTX_free);
    QByteArray aad = Version + client.toUtf8();
    QByteArray output(input.size()+EVP_MAX_BLOCK_LENGTH, Qt::Uninitialized);
    int n=0, tail=0;
    if (!ctx || EVP_CipherInit_ex(ctx.get(), EVP_aes_256_gcm(), nullptr, bytes(key), bytes(nonce), encrypt)!=1
        || EVP_CipherUpdate(ctx.get(), nullptr, &n, bytes(aad), int(aad.size()))!=1
        || EVP_CipherUpdate(ctx.get(), bytes(output), &n, bytes(input), int(input.size()))!=1
        || (!encrypt && EVP_CIPHER_CTX_ctrl(ctx.get(), EVP_CTRL_GCM_SET_TAG, TagBytes, tag.data())!=1)
        || EVP_CipherFinal_ex(ctx.get(), bytes(output)+n, &tail)!=1
        || (encrypt && EVP_CIPHER_CTX_ctrl(ctx.get(), EVP_CTRL_GCM_GET_TAG, TagBytes, tag.data())!=1)) return {};
    output.resize(n+tail);
    return output;
}
}

DriveSession DriveSession::load(const QString &base, const QString &client) {
    const auto dir = keyDirectory(base);
    if (dir.isEmpty() || !privatePath(dir, true)) return {};
    const auto blob = readPrivate(record(base));
    if (!blob.startsWith(Version) || blob.size()<=Version.size()+NonceBytes+TagBytes) return {};
    auto tag = blob.right(TagBytes);
    auto plain = cryptRecord(false, readPrivate(dir+"/key"), blob.mid(Version.size(),NonceBytes),
                             tag, blob.sliced(Version.size()+NonceBytes).chopped(TagBytes), client);
    const auto data = QJsonDocument::fromJson(plain).object();
    return {data["account"].toString(), data["root"].toString(), data["refresh"].toString()};
}

bool DriveSession::save(const QString &base, const QString &client) const {
    const auto dir = keyDirectory(base);
    if (!valid() || dir.isEmpty() || !QDir().mkpath(dir, QFileDevice::ReadOwner |
        QFileDevice::WriteOwner | QFileDevice::ExeOwner) || !privatePath(dir, true)) return false;
    auto key = readPrivate(dir+"/key");
    if (key.isEmpty()) {
        key.resize(KeyBytes);
        if (RAND_priv_bytes(bytes(key),KeyBytes)!=1 || !writePrivate(dir+"/key",key)) return false;
    }
    QByteArray nonce(NonceBytes, Qt::Uninitialized), tag(TagBytes, Qt::Uninitialized);
    if (RAND_bytes(bytes(nonce),NonceBytes)!=1) return false;
    auto data = QJsonDocument(QJsonObject{{"account",account},{"root",root},{"refresh",refresh}})
                    .toJson(QJsonDocument::Compact);
    auto cipher = cryptRecord(true,key,nonce,tag,data,client);
    const auto blob = Version+nonce+cipher+tag;
    return !cipher.isEmpty() && blob.size()<=MaxBytes && writePrivate(record(base),blob);
}

bool DriveSession::clear(const QString &base) {
    const auto dir = keyDirectory(base);
    const auto path = record(base);
    const bool removed = !QFile::exists(path) || QFile::remove(path);
    const bool keyRemoved = !dir.isEmpty() && (!QFile::exists(dir+"/key") ||
        (privatePath(dir,true) && QFile::remove(dir+"/key")));
    return removed && keyRemoved;
}
