#pragma once
#include <QObject>
#include <QJSEngine>
#include <QJsonArray>
#include <QJsonObject>
#include <QVariantMap>
class ReducerPlatform : public QObject {
 Q_OBJECT
public:
 using QObject::QObject;
 Q_INVOKABLE QVariantMap parseUrl(const QString &text) const;
};
class Reducer {
public:
 Reducer();
 QJsonObject document(const QJsonArray &events);
 QJsonArray folders(const QJsonArray &events);
 QJsonObject folderEvent(const QJsonObject &event);
 QByteArray folderBytes(const QJsonObject &event);
private:
 ReducerPlatform platform_;
 QJSEngine engine_;
 QJSValue doc_,folders_,folderEvent_;
 QJsonValue call(const QJSValue &function,const QJsonValue &arg);
};
