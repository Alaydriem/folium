# Folium Privacy Statement

**Last Updated: January 1 2027**

## Introduction

Folium is an app for notes and artifacts. Your notes are files on your own device, in folders that you choose. If you set up sync, Folium copies them to a git server that you choose.

This statement explains what data we, Alaydriem ("Developer," "we," "us," or "our"), collect through the app.

**Key Point:** Folium has no account and no ads. It sends us crash reports, which you can turn off. It sends usage data only if you choose "Share". Neither holds your notes or their names.

---

## Data We Collect

Folium sends two kinds of report. Crash reports go to Sentry (sentry.io). Usage data goes to PostHog (posthog.com). These two companies hold the reports for us.

### In every report

- The version of Folium.
- The system (Windows, macOS, Linux, Android, iOS or iPadOS) and the version of the system.
- The kind of device: phone, tablet or computer.
- The Installation ID: a random number that Folium makes on your device. It is not made from your name, your device or your notes.
- The time of the fault or of the event.
- A random number for the report itself.

### Crash reports

Crash reports are **on until you turn them off**. A report is made when Folium crashes, or when it meets an error. It holds:

- The kind of fault: a crash, an error, or the type name of an error on a screen of Folium, such as "TypeError". It also says how serious the fault is.
- The place in the code where it failed, and the calls that led there: names of code files and functions, line and column numbers, memory addresses, and whether each is code of Folium.
- The program files that those calls are in, such as Folium itself or a system library: the name, the build ID, and the place and size in memory.
- The device model of a phone or tablet. Only the report of a crash holds it.
- Technical labels that Sentry needs: the language of the code, whether the build is for release or for development, the name and version of the part of Folium that wrote the report, a key that puts equal faults together, the length of the report, and a request not to record your IP address.

### Usage data

Folium sends usage data **only after you choose "Share"**. It asks at the first start on a device with no notebook. On other devices you can turn it on in Settings. You can change your answer there at any time. There are three events:

- **Folium was used.** At most once a day, on a day when its window was in front.
- **A notebook was cloned.** How many seconds it took, its size group (under 10 MB, 10 to 100 MB, or over 100 MB), and if it worked or the kind of failure.
- **A sync server was joined.** If it worked or the kind of failure.

Each event also asks PostHog to make no profile of you and to look up no place from your address.

### What the reports never hold

The words of an error message, the text of your notes, the names of notebooks, notes and folders, the name of your device, your author name and email address, and the addresses of your servers. There are no memory dumps and no log lines. Folium writes a log for finding faults, and it stays on your device.

### What Sentry and PostHog see when a report arrives

As with every connection on the internet, both see your IP address and the time of arrival. We set both services not to store the IP address. A report also says that it comes from Folium, with its version, and which of our projects it is for.

A report waits in a file on your device until the service takes it or refuses it. At most 20 wait, and the oldest goes first. A fault at the same place in the code is reported at most once a day.

---

## Data That Leaves Your Device

Apart from the reports above, Folium sends data to other places only for the features below.

- **Sync.** Folium sends the notes and files of a notebook to the git server whose address you entered. Each saved version also carries the author name and email address from your settings, and can carry the name of your device. Folium uses your access token only to sign in to that server.
- **The sync server.** This is optional, and you or someone you trust runs it. It tells your other devices that there is something new. It never gets your notes. It sees your IP address and a code for each notebook, not its name.
- **Web pictures in notes.** When a note shows a picture from the web, Folium loads it from that website, which then sees your IP address and the address of the picture. For a file outside your notebooks, Folium does this only if you allow web content in Settings.
- **Web content in artifacts.** An HTML page can load content from the web only if you allow it in Settings. The websites it contacts then see your IP address, and the page can send them what it contains.
- **Links.** A web link opens in your browser.
- **Android backup.** If backup is on for your phone, Android saves a small Folium file to your backup account. It holds some of your settings, your author name and email address, and the names and sync addresses of your notebooks. It does not hold your notes, access tokens, privacy switches or Installation ID.
- **iPhone and iPad backup.** If you back up your iPhone or iPad to iCloud or to a computer, the backup can hold the data of Folium on that device: your notebooks and notes, your settings with your author name and email address, the privacy switches, the Installation ID and reports that wait. Access tokens are stored so that they do not move to another device.

We do not run the git server, the sync server, the websites or the backup service. Whoever runs them decides what they store and for how long. Your operating system and app store can also collect data under their own policies.

---

## Your Choices

In Settings, under "Privacy":

- **Send crash reports.** On until you turn it off.
- **Share usage data.** Off until you choose "Share" or turn it on.
- **Make a new one.** Gives you a new Installation ID. Later reports carry the new one.

When you turn a switch off, Folium makes no new report of that kind and deletes the ones that wait.

Also:

- Use Folium without sync, and your notes stay on your device.
- Web content in artifacts is off until you turn it on in Settings.
- To delete your data, delete the notebook folders on your devices, and the copies on your git server.

---

## Children's Privacy

Folium is not directed at children under 13. We do not knowingly collect personal data from children. The reports hold no name, age or contact address, so we cannot tell who sent one. A parent or guardian can turn both switches off.

---

## Your Rights (GDPR, CCPA/CPRA)

The reports are tied to the random Installation ID, not to your name. To see or delete the reports of your device, write to us with the Installation ID that Settings shows. Do this before you make a new one, because we cannot connect an old ID to you. We do not sell personal information, and we do not share it for advertising. For data on your git server or sync server, contact the person or company that runs it.

---

## Changes to This Statement

We will update this statement, and the "Last Updated" date, before a version of Folium that collects anything new is released.

---

## Contact

If you have questions about this privacy statement, you can reach us at:

privacy @ alaydriem . com
