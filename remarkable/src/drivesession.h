#pragma once
#include <QString>

// Only the refresh grant and its verified namespace survive an app restart.
struct DriveSession {
    QString account, root, refresh;
    bool valid() const { return !account.isEmpty() && !root.isEmpty() && !refresh.isEmpty(); }
    static DriveSession load(const QString &base, const QString &client);
    bool save(const QString &base, const QString &client) const;
    static bool clear(const QString &base);
};
