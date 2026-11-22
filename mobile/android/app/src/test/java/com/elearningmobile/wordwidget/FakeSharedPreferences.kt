package com.elearningmobile.wordwidget

import android.content.SharedPreferences

/**
 * In-memory SharedPreferences for JVM tests (TASK-WW-003). Keeps the store
 * tests on the JVM without Robolectric or an emulator.
 */
class FakeSharedPreferences : SharedPreferences {
  private val values = mutableMapOf<String, Any?>()
  private val listeners = mutableSetOf<SharedPreferences.OnSharedPreferenceChangeListener>()

  override fun getAll(): MutableMap<String, *> = values.toMutableMap()

  override fun getString(key: String?, defValue: String?): String? =
    values[key] as? String ?: defValue

  override fun getStringSet(key: String?, defValues: Set<String>?): Set<String>? {
    @Suppress("UNCHECKED_CAST")
    return values[key] as? Set<String> ?: defValues
  }

  override fun getInt(key: String?, defValue: Int): Int = values[key] as? Int ?: defValue

  override fun getLong(key: String?, defValue: Long): Long = values[key] as? Long ?: defValue

  override fun getFloat(key: String?, defValue: Float): Float = values[key] as? Float ?: defValue

  override fun getBoolean(key: String?, defValue: Boolean): Boolean =
    values[key] as? Boolean ?: defValue

  override fun contains(key: String?): Boolean = values.containsKey(key)

  override fun edit(): SharedPreferences.Editor = FakeEditor()

  override fun registerOnSharedPreferenceChangeListener(
    listener: SharedPreferences.OnSharedPreferenceChangeListener?
  ) {
    if (listener != null) {
      listeners.add(listener)
    }
  }

  override fun unregisterOnSharedPreferenceChangeListener(
    listener: SharedPreferences.OnSharedPreferenceChangeListener?
  ) {
    listeners.remove(listener)
  }

  private inner class FakeEditor : SharedPreferences.Editor {
    private val changes = mutableMapOf<String, Any?>()
    private val removals = mutableSetOf<String>()
    private var clearRequested = false

    override fun putString(key: String?, value: String?): SharedPreferences.Editor {
      changes[key.orEmpty()] = value
      return this
    }

    override fun putStringSet(
      key: String?,
      values: Set<String>?
    ): SharedPreferences.Editor {
      changes[key.orEmpty()] = values
      return this
    }

    override fun putInt(key: String?, value: Int): SharedPreferences.Editor {
      changes[key.orEmpty()] = value
      return this
    }

    override fun putLong(key: String?, value: Long): SharedPreferences.Editor {
      changes[key.orEmpty()] = value
      return this
    }

    override fun putFloat(key: String?, value: Float): SharedPreferences.Editor {
      changes[key.orEmpty()] = value
      return this
    }

    override fun putBoolean(key: String?, value: Boolean): SharedPreferences.Editor {
      changes[key.orEmpty()] = value
      return this
    }

    override fun remove(key: String?): SharedPreferences.Editor {
      removals.add(key.orEmpty())
      return this
    }

    override fun clear(): SharedPreferences.Editor {
      clearRequested = true
      return this
    }

    override fun commit(): Boolean {
      apply()
      return true
    }

    override fun apply() {
      if (clearRequested) {
        values.clear()
      }
      removals.forEach { values.remove(it) }
      values.putAll(changes)
      val changed = removals + changes.keys
      listeners.toList().forEach { listener ->
        changed.forEach { key ->
          listener.onSharedPreferenceChanged(this@FakeSharedPreferences, key)
        }
      }
    }
  }
}
