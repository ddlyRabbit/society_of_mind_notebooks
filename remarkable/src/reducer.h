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
 Q_INVOKABLE QString uuid() const;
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
 // The first start, and a folder's structure again (web/src/starter-notebooks.js).
 QJsonArray workspaces()const;
 QJsonArray welcomeArt()const;
 QJsonObject newNotebooks(const QJsonObject &request)const;
 QString folderTemplate(const QString &folder,const QJsonArray &docs)const;
 QJsonArray textLines(const QString &text)const;
 /** The part of a typed note that stays on its page, and the rest, which goes on to the next one: {first, rest}. */
 QJsonObject splitText(const QString &text,int line,int at)const;
 /** The words typed into a note, put onto what it holds now: {text, said} (web/src/keep-both.js). */
 QJsonObject keepBoth(const QString &was,const QString &now,const QString &typed,int columns)const;
 /** What moves when empty space is opened or closed (web/src/page-space.js). */
 QJsonObject space(const QJsonObject &request)const;
private:
 ReducerPlatform platform_;
 QJSEngine engine_;
 QJSValue doc_,folders_,folderEvent_,matches_,meeting_,workspaces_,art_,notebooks_,lines_,split_,both_,template_,space_;
 static QJsonValue call(const QJSValue &function,const QJsonValue &arg);
};
