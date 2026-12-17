{{- define "dotbook.name" -}}
{{- default .Release.Name .Values.fullnameOverride -}}
{{- end -}}

{{/* Keep the 0.1.x immutable Deployment selector and claim names. */}}
{{- define "dotbook.selector" -}}
app.kubernetes.io/instance: {{ .Release.Name | quote }}
{{- end -}}

{{- define "dotbook.labels" -}}
{{- $standard := dict "app.kubernetes.io/name" .Chart.Name "app.kubernetes.io/instance" .Release.Name "app.kubernetes.io/managed-by" .Release.Service "helm.sh/chart" (printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_") -}}
{{- toYaml (merge $standard .Values.commonLabels) -}}
{{- end -}}

{{- define "dotbook.metadata" -}}
{{- $root := .root -}}
name: {{ default (include "dotbook.name" $root) .name | quote }}
namespace: {{ $root.Release.Namespace | quote }}
labels:
  {{- include "dotbook.labels" $root | nindent 2 }}
{{- with merge (deepCopy (default dict .annotations)) $root.Values.commonAnnotations }}
annotations:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- end -}}

{{- define "dotbook.serviceAccount" -}}
{{- if .Values.serviceAccount.create -}}
{{- default (include "dotbook.name" .) .Values.serviceAccount.name -}}
{{- else -}}
{{- default "default" .Values.serviceAccount.name -}}
{{- end -}}
{{- end -}}

{{- define "dotbook.claim" -}}
{{- default (printf "%s-books" (include "dotbook.name" .)) .Values.storage.existingClaim -}}
{{- end -}}

{{- define "dotbook.backupClaim" -}}
{{- default (printf "%s-backups" (include "dotbook.name" .)) .Values.backup.storage.existingClaim -}}
{{- end -}}

{{- define "dotbook.image" -}}
{{- $img := .Values.image -}}
{{- if kindIs "string" $img -}}
image: {{ required "Supply a Studio image" $img | quote }}
imagePullPolicy: IfNotPresent
{{- else -}}
{{- $repo := required "Set image.repository to your Studio repository" $img.repository -}}
{{- if $img.digest }}
image: {{ printf "%s@%s" $repo $img.digest | quote }}
{{- else }}
image: {{ printf "%s:%s" $repo (required "Set image.tag or image.digest" $img.tag) | quote }}
{{- end }}
imagePullPolicy: {{ $img.pullPolicy }}
{{- end -}}
{{- end -}}

{{- define "dotbook.pod" -}}
serviceAccountName: {{ include "dotbook.serviceAccount" . | quote }}
automountServiceAccountToken: false
enableServiceLinks: false
securityContext:
  {{- toYaml .Values.podSecurityContext | nindent 2 }}
{{- $secrets := .Values.imagePullSecrets }}
{{- with .Values.imagePullSecret }}
{{- $secrets = append $secrets (dict "name" .) }}
{{- end }}
{{- with $secrets }}
imagePullSecrets:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- with .Values.nodeSelector }}
nodeSelector:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- with .Values.tolerations }}
tolerations:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- with .Values.priorityClassName }}
priorityClassName: {{ . | quote }}
{{- end }}
{{- with .Values.runtimeClassName }}
runtimeClassName: {{ . | quote }}
{{- end }}
{{- end -}}

{{- define "dotbook.dataMount" -}}
- name: books
  mountPath: /data
  {{- with .Values.storage.subPath }}
  subPath: {{ . | quote }}
  {{- end }}
{{- end -}}

{{/* CronJob names are capped at 52 characters, even for a 53-character release. */}}
{{- define "dotbook.backupName" -}}
{{- $name := printf "%s-backup" (include "dotbook.name" .) -}}
{{- if gt (len $name) 52 -}}
{{- printf "%s-%s" (trunc 43 $name) (trunc 8 (sha256sum $name)) -}}
{{- else -}}
{{- $name -}}
{{- end -}}
{{- end -}}

{{/* Both jobs must provision and use the snapshot volume on the writer's node. */}}
{{- define "dotbook.colocate" -}}
affinity:
  podAffinity:
    requiredDuringSchedulingIgnoredDuringExecution:
      - labelSelector:
          matchLabels:
            {{- include "dotbook.selector" . | nindent 12 }}
            app.kubernetes.io/name: dotbook
        topologyKey: kubernetes.io/hostname
{{- end -}}
