<template>
  <FtSettingsSection
    :title="$t('Settings.Subscription Settings.Subscription Settings')"
  >
    <div class="switchColumnGrid">
      <div class="switchColumn">
        <FtToggleSwitch
          :label="$t('Settings.Subscription Settings.Fetch Automatically')"
          :default-value="fetchSubscriptionsAutomatically"
          :tooltip="$t('Tooltips.Subscription Settings.Fetch Automatically')"
          compact
          @change="updateFetchSubscriptionsAutomatically"
        />
        <FtToggleSwitch
          :label="$t('Settings.Subscription Settings.Fetch Feeds from RSS')"
          :default-value="useRssFeeds"
          :tooltip="$t('Tooltips.Subscription Settings.Fetch Feeds from RSS')"
          compact
          @change="updateUseRssFeeds"
        />
        <FtToggleSwitch
          :label="$t('Settings.Subscription Settings.Confirm Before Unsubscribing')"
          :default-value="unsubscriptionPopupStatus"
          compact
          @change="updateUnsubscriptionPopupStatus"
        />
      </div>
      <div class="switchColumn">
        <FtToggleSwitch
          :label="$t('Settings.Subscription Settings.Limit the number of videos displayed for each channel')"
          :default-value="onlyShowLatestFromChannel"
          compact
          @change="updateOnlyShowLatestFromChannel"
        />
        <div class="onlyShowLatestFromChannelNumber">
          <FtSlider
            :label="$t('Settings.Subscription Settings.To')"
            :default-value="onlyShowLatestFromChannelNumber"
            :disabled="!onlyShowLatestFromChannel"
            :min-value="1"
            :max-value="30"
            :step="1"
            @change="updateOnlyShowLatestFromChannelNumber"
          />
        </div>
      </div>
    </div>
    <div class="retentionBlock">
      <h3 class="retentionTitle">
        {{ $t('Settings.Subscription Settings.History Retention') }}
      </h3>
      <FtSelect
        :placeholder="$t('Settings.Subscription Settings.Retention Mode')"
        :value="subscriptionRetentionMode"
        :select-names="retentionModeNames"
        :select-values="retentionModeValues"
        :icon="['fas', 'clock-rotate-left']"
        @change="updateSubscriptionRetentionMode"
      />
      <FtSlider
        v-if="subscriptionRetentionMode === 'age'"
        :label="$t('Settings.Subscription Settings.Keep videos newer than (days)')"
        :default-value="subscriptionRetentionAgeDays"
        :min-value="1"
        :max-value="365"
        :step="1"
        @change="updateSubscriptionRetentionAgeDays"
      />
      <FtSlider
        v-else-if="subscriptionRetentionMode === 'count'"
        :label="$t('Settings.Subscription Settings.Keep newest N per channel')"
        :default-value="subscriptionRetentionCountPerChannel"
        :min-value="10"
        :max-value="5000"
        :step="10"
        @change="updateSubscriptionRetentionCountPerChannel"
      />
      <FtSlider
        v-else-if="subscriptionRetentionMode === 'size'"
        :label="$t('Settings.Subscription Settings.Maximum cache size (MB)')"
        :default-value="subscriptionRetentionSizeMb"
        :min-value="50"
        :max-value="10000"
        :step="50"
        @change="updateSubscriptionRetentionSizeMb"
      />
    </div>
  </FtSettingsSection>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from '../../composables/use-i18n-polyfill'

import FtSelect from '../FtSelect/FtSelect.vue'
import FtSettingsSection from '../FtSettingsSection/FtSettingsSection.vue'
import FtSlider from '../FtSlider/FtSlider.vue'
import FtToggleSwitch from '../FtToggleSwitch/FtToggleSwitch.vue'

import store from '../../store/index'

const { t } = useI18n()

/** @type {import('vue').ComputedRef<boolean>} */
const fetchSubscriptionsAutomatically = computed(() => store.getters.getFetchSubscriptionsAutomatically)

/**
 * @param {boolean} value
 */
function updateFetchSubscriptionsAutomatically(value) {
  store.dispatch('updateFetchSubscriptionsAutomatically', value)
}

/** @type {import('vue').ComputedRef<boolean>} */
const useRssFeeds = computed(() => store.getters.getUseRssFeeds)

/**
 * @param {boolean} value
 */
function updateUseRssFeeds(value) {
  store.dispatch('updateUseRssFeeds', value)
}

/** @type {import('vue').ComputedRef<boolean>} */
const unsubscriptionPopupStatus = computed(() => store.getters.getUnsubscriptionPopupStatus)

/**
 * @param {boolean} value
 */
function updateUnsubscriptionPopupStatus(value) {
  store.dispatch('updateUnsubscriptionPopupStatus', value)
}

/** @type {import('vue').ComputedRef<boolean>} */
const onlyShowLatestFromChannel = computed(() => store.getters.getOnlyShowLatestFromChannel)

/**
 * @param {boolean} value
 */
function updateOnlyShowLatestFromChannel(value) {
  store.dispatch('updateOnlyShowLatestFromChannel', value)
}

/** @type {import('vue').ComputedRef<number>} */
const onlyShowLatestFromChannelNumber = computed(() => store.getters.getOnlyShowLatestFromChannelNumber)

/**
 * @param {number} value
 */
function updateOnlyShowLatestFromChannelNumber(value) {
  store.dispatch('updateOnlyShowLatestFromChannelNumber', value)
}

/** @type {import('vue').ComputedRef<'age' | 'count' | 'size'>} */
const subscriptionRetentionMode = computed(() => store.getters.getSubscriptionRetentionMode)

/** @type {import('vue').ComputedRef<number>} */
const subscriptionRetentionAgeDays = computed(() => store.getters.getSubscriptionRetentionAgeDays)

/** @type {import('vue').ComputedRef<number>} */
const subscriptionRetentionCountPerChannel = computed(() => store.getters.getSubscriptionRetentionCountPerChannel)

/** @type {import('vue').ComputedRef<number>} */
const subscriptionRetentionSizeMb = computed(() => store.getters.getSubscriptionRetentionSizeMb)

const retentionModeValues = computed(() => {
  const values = ['age', 'count']
  // Size mode requires file-system access (fs.stat on the NeDB file), which is unavailable
  // in the web build.
  if (process.env.IS_ELECTRON) {
    values.push('size')
  }
  return values
})

const retentionModeNames = computed(() => {
  return retentionModeValues.value.map(v => {
    switch (v) {
      case 'age': return t('Settings.Subscription Settings.By Age')
      case 'count': return t('Settings.Subscription Settings.By Count per Channel')
      case 'size': return t('Settings.Subscription Settings.By Total Size')
      default: return v
    }
  })
})

function updateSubscriptionRetentionMode(value) {
  store.dispatch('updateSubscriptionRetentionMode', value)
}

function updateSubscriptionRetentionAgeDays(value) {
  store.dispatch('updateSubscriptionRetentionAgeDays', value)
}

function updateSubscriptionRetentionCountPerChannel(value) {
  store.dispatch('updateSubscriptionRetentionCountPerChannel', value)
}

function updateSubscriptionRetentionSizeMb(value) {
  store.dispatch('updateSubscriptionRetentionSizeMb', value)
}
</script>

<style scoped src="./SubscriptionSettings.css" />
