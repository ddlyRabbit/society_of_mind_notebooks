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
 QJsonObject meetingDisplay(const QJsonObject &records)const;
 QJsonArray folders(const QJsonArray &events);
 QJsonObject folderEvent(const QJsonObject &event);
 QByteArray folderBytes(const QJsonObject &event);
 bool matches(const QJsonObject &doc,const QString &query)const;
private:
 ReducerPlatform platform_;
 QJSEngine engine_;
 QJSValue doc_,folders_,folderEvent_,matches_,meeting_;
 static QJsonValue call(const QJSValue &function,const QJsonValue &arg);
};
