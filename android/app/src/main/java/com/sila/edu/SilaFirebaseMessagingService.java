package com.sila.edu;

import androidx.annotation.NonNull;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Collections;
import java.util.Map;

public class SilaFirebaseMessagingService extends FirebaseMessagingService {

    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        SilaNotificationHelper.saveFcmToken(getApplicationContext(), token);
        SilaNotificationsPlugin.emitFcmToken(token);
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);
        Map<String, String> data = remoteMessage.getData();
        RemoteMessage.Notification notif = remoteMessage.getNotification();

        String title = notif != null && notif.getTitle() != null && !notif.getTitle().isEmpty()
            ? notif.getTitle()
            : data.getOrDefault("title", "Sila · صلة");
        String body = notif != null && notif.getBody() != null && !notif.getBody().isEmpty()
            ? notif.getBody()
            : data.getOrDefault("body", "");

        String section = data.get("target_section");
        if (section == null || section.isEmpty()) {
            section = data.getOrDefault("section", "workspace");
        }

        String relatedId = data.get("related_id");
        if (relatedId == null || relatedId.isEmpty()) {
            relatedId = data.getOrDefault("relatedId", "");
        }

        String type = data.getOrDefault("type", "general");
        String notifId = data.get("notification_id");
        if (notifId == null || notifId.isEmpty()) {
            notifId = data.get("id");
        }
        if (notifId == null || notifId.isEmpty()) {
            notifId = remoteMessage.getMessageId();
        }
        if (notifId != null && !notifId.isEmpty()) {
            SilaNotificationHelper.markSeenIds(getApplicationContext(), Collections.singleton(notifId));
        }

        if ((title != null && !title.isEmpty()) || (body != null && !body.isEmpty())) {
            SilaNotificationHelper.showNotification(
                getApplicationContext(),
                notifId != null ? notifId : "",
                title != null ? title : "Sila · صلة",
                body != null ? body : "",
                section,
                relatedId != null ? relatedId : "",
                type
            );
        }
    }
}
