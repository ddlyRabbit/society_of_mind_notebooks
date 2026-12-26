#pragma once
#include <QObject>
#include <QJsonArray>
#include <QJsonObject>
#include <QVariantList>
#include <QDir>
class Workspace : public QObject {
 Q_OBJECT
 Q_PROPERTY(QVariantList documents READ documents NOTIFY changed)
 Q_PROPERTY(QVariantList pages READ pages NOTIFY changed)
 Q_PROPERTY(QString active READ active NOTIFY changed)
 Q_PROPERTY(QString title READ title NOTIFY changed)
 Q_PROPERTY(QString error READ error NOTIFY errorChanged)
public:
 explicit Workspace(const QString &root,QObject *parent=nullptr);
 QVariantList documents() const; QVariantList pages() const;
 QString active()const{return active_;} QString title()const; QString error()const{return error_;}
 Q_INVOKABLE void create(const QString &title,const QString &paper);
 Q_INVOKABLE void open(const QString &id);
 Q_INVOKABLE void rename(const QString &title);
 Q_INVOKABLE void grow(const QString &lastId);
 Q_INVOKABLE void changePaper(const QString &page,const QString &paper);
 Q_INVOKABLE QVariantList strokes(const QString &page);
 Q_INVOKABLE bool addStroke(const QString &page,const QVariantMap &stroke);
 Q_INVOKABLE bool erase(const QString &page,const QStringList &ids);
 Q_INVOKABLE bool undo(const QString &page);
 Q_INVOKABLE void clearError();
  QString rootPath()const{return root_.absolutePath();}
  void switchRoot(const QString &path);
  void reload();
signals: void changed(); void inkChanged(const QString &page); void errorChanged();
private:
 QDir root_; QString active_,error_; qint64 clock_=0;
 QMap<QString,QJsonArray> events_; QMap<QString,QJsonObject> docs_;
 QMap<QString,QJsonArray> ink_; QMap<QString,QList<QJsonArray>> history_;
 QString inkKey(const QString &page)const; QJsonObject reduce(const QJsonArray &);
 bool write(const QString &path,const QByteArray &bytes);
 void event(const QString &doc,const QString &kind,const QJsonObject &payload);
 bool commitInk(const QString &page,const QJsonArray &ops); QJsonArray pageOps(const QString &page);
 void fail(const QString &message);
};
