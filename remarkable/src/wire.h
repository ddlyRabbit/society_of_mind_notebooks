#pragma once
#include <QByteArray>
#include <QJsonArray>
#include <QJsonObject>
#include <QString>
namespace Wire {
QString hash(const QByteArray &);
QString physical(const QString &path, const QString &digest);
QStringList parsePhysical(const QString &);
QByteArray encode(const QJsonArray &ops);
QJsonArray decode(const QByteArray &bytes);
QJsonArray materialize(const QJsonArray &ops);
bool sameOperation(const QJsonObject &a,const QJsonObject &b);
bool validId(const QString &value);
QString uuid();
QByteArray gzip(const QByteArray &raw);
QByteArray gunzip(const QByteArray &packed,qint64 most);
}
